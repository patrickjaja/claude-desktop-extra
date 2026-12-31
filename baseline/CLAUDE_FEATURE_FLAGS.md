# Claude Desktop Feature Flag Architecture

Reference documentation for the feature flag system in Claude Desktop's Electron app, to aid patch maintenance. The architecture/prose below was first written against v1.8555.2; minified names drift every release, so the **version history table at the bottom is the authoritative record of renames** (current through v20.12914.0; since v1.26832.0 the minifier emits backtick string literals, so grep with quote-tolerant classes; since v1.32352.1 it also emits numeric object keys UNQUOTED - `2973881027:DO(...)` - so a quoted-literal-only sweep reports false "removed" flags; sweep `[,{(]\d{6,10}:` keys too. **Since v20.10192.0 that sweep is not enough:** a numeric key is written in HEX when that is shorter (`0xb00fce:{rule:"remote"}` = `11538382`, 350 of the 3p rule-table keys) and keys of 2^31 or more are QUOTED (`"2157792726":{rule:"forced",value:!1}`), so a decimal-key sweep alone reported 161 false "gone" IDs on that bump. Collect quoted literals + decimal keys + `[,{(]0x[0-9a-f]+:` keys converted to decimal, and treat an ID as a real read only when it also occurs somewhere not followed by `:{rule:`). Always cross-check a specific name there before trusting it.

**Code-split caveat (v1.19367.0+):** the main bundle is split into `index.js` (stub) + content-hashed `index.chunk-*.js` files + `index.pre.js`. From v1.26832.0 to v1.40609.0 there was a **second chunk family**, `index2.chunk-*.js`, belonging to the same logical bundle; **v1.46388.2 folds it back into one family** (158 `index.chunk-*` files, no `index2.chunk-*`; 155 in v1.49585.0, 199 in v2.2553.0). The orchestrator stages `index*.chunk-*` and therefore covers both layouts. Minified names are **per-chunk**: the same function can appear under different local names in different chunks (e.g. the boolean flag reader is `AI()` in the chunk that holds the registry but `t.Qu()` behind an import alias elsewhere). When grepping, search across ALL `index*.js` files (or the orchestrator's concatenation), and do not assume one canonical name per function.

Which chunk holds what also moves between releases - the static registry sat in `index2.chunk-*` in v1.28929.0 and in `index.chunk-*` since v1.30096.1 (registry, merger, GrowthBook store, reader exports AND the features Zod schema all in `index.chunk-2msQmYUI.js` in v18.35363.2, `index.chunk-FTNmtlUY.js` in v18.19841.1, `index.chunk-CMMDcOF6.js` in v6.28899.2, `index.chunk-BHnyA0sz.js` in v2.2553.0, `index.chunk-EgDgo76G.js` in v1.49585.0, `index.chunk-DrnJEXHK.js` in v1.46388.2, `index.chunk-Ci77nY41.js` in v1.40609.0, `index.chunk-DkKx6nb2.js` in v1.37937.0, `index.chunk-RiH_RK8u.js` in v1.34493.1, `index.chunk-CdfeLm1B.js` in v1.32885.1, `index.chunk-BFWQf1ai.js` in v1.32352.1). **An audit concat built from `index.chunk-*` alone is not the bundle**; it will show real, still-present flags as "removed". Always concatenate both families. Concatenate `index.pre.js` too (and since v18.19841.1 `.vite/build/managedConfigSchemas.js`, where upstream moved the 245+ `flatKey:` managed-config Zod schemas out of `index.pre.js`): it is where the platform-gate audit finds counts the chunk-only concat misses. For **flag IDs** specifically it adds nothing - in v18.35363.2 the `index.pre.js`+`index.js`+chunks concat yields 1,555 catalogued store-consulted flags (1,426 in v18.19841.1, 1,150 in v6.28899.2, 415 in v2.2553.0, 354 in v1.49585.0), and none of the registry / merger / store-setter / production-gate anchors appears in `index.pre.js` or `managedConfigSchemas.js` at all. Validate the scope the same way every time: the OLD concat must reproduce the flag count this file records for the previous version before the NEW one is trusted.

## Overview

Feature flags are controlled by a 3-layer system (current minified names — see version-history table for the rename trail):

1. **`TV()` (static, module-scoped)** - Calls individual feature functions, builds base object (was `Jz()` in v1.49585.0, `OB()` in v1.46388.2, `iB()` in v1.40609.0, `fB()` in v1.37937.0, `uR()` in v1.34493.1, `RH()` in v1.32885.1, `JB()` in v1.32352.1, `$V()` in v1.30096.1, `X()` in v1.26832.0-v1.28929.0, `Ku()` in v1.20186.1-v1.21459.0, `yh()` in v1.19367.0, `sM()` in v1.18286.x). The maturity post-processor is called INLINE (since v1.32885.1) - `function TV(){let e=nBn();return ZBn({launch:gV,coworkBrowser:CBn(),artifactsPane:wV(),nativeQuickEntry:wzn(),...})}` in v2.2553.0 (was `function Jz(){let e=MEn();return bDn({launch:Hz,...})}` in v1.49585.0) - `launch` is a STATIC always-supported entry (flag `2976814254` is gone from the bundle), not an async override; the yukonSilver/Gems/GemsCache status is hoisted once (`let e=nBn()`, was `MEn()`/`cSn()`/`usn()`/`f3t()`/`tZt()`/`V2t()`/`e9t()`). The post-processor `ZBn()` (was `bDn()`/`USn()`/`Hsn()`/`U3t()`/`CZt()`/`l4t()`/`S9t()`/`u$t()`) stamps `maturity:"beta"` onto supported features in a list (beta list const `OLn`, was `Ewn`/`fbn`/`Ian`/`f2t`; in v2.2553.0 it still holds the single entry `surfaceTogglesPreview`; cosmetic, no gating). Supported constant `gV={status:"supported"}` (was `Hz`/`CB`/`tB`/`lB`/`cR`/`LH`/`qB`). Since v1.46388.2 the minifier emits plain double-quoted strings again (`{status:"unavailable"}`, not backticks), so quote-tolerant classes stay necessary across releases. 89 static entries in v2.2553.0 (73 in v1.49585.0, 71 in v1.46388.2, 64 in v1.40609.0, 62 in v1.37937.0, 59 in v1.34493.1, 57 in v1.32885.1).
2. **`QBn(e)` (async merger)** (was `xDn(e)` in v1.49585.0, `WSn(e)` in v1.46388.2, `oB(e)` in v1.40609.0, `mB(e)` in v1.37937.0, `wZt` in v1.34493.1, `u4t` in v1.32885.1, `C9t` in v1.32352.1) - since v1.37937.0 it takes an options argument (`e?.primeManagedPreviewPolicy`, which drives two extra non-destructured `Promise.all` slots). Spreads `TV()` and applies the async overrides: returns `{...TV(),...v}` where `v={telescopeBridge,louderPenguin,coworkKappa,coworkArtifacts,coworkAutoModeAlwaysAllowOverride,sideSessions,coworkWatchRecord,coworkCopperHeron,coworkWatchers,ccdGitEngine,sessionPrOwnership,violinBow,violinBowHomeSettings,computerUseAppScoped,wslForkSession,ccdConnectorTools,chillingSlothSshPuttyKeyConversion}` (**17 override keys as of v2.2553.0** over 16 distinct `Promise.all` slots; 13 in v1.46388.2-v1.49585.0, 10 in v1.34493.1, 9 in v1.32352.1-v1.32885.1, 8 in v1.26832.0-v1.30096.1. Four keys joined in v2.2553.0: `telescopeBridge`, `coworkCopperHeron`, `ccdConnectorTools`, `chillingSlothSshPuttyKeyConversion`. `sessionPrOwnership` still reuses the SAME destructured slot as `ccdGitEngine` (`ccdGitEngine:l,sessionPrOwnership:l`), i.e. both are gated by flag `959099749` via the 5s-delayed probe helper `DV(RB)` in v2.2553.0 (was `Yz(bz)`/`kB(nB)`/`aB(Bz)`/`pB(Jz)`/`dR(qL)`/`zH(SH)`/`YB(jB)`)). **Helpers (v2.2553.0 names):** `DV(e)` = `await eu(5e3); await rx(); e()?supported:unavailable` (5s delay + `waitForGrowthBookSettled`, was `Yz`/`kB`); `NBn(e)` = yukonSilver-gated `DV` (was `sDn`/`jSn`); `bBn(e)` = `Bz()?DV(e):yBn(e)`, where `Bz()` is the watch-record platform set `new Set(["darwin","win32"])`; `qBn(key,fn)` registers a gate in the change-observer map consumed by `XBn`. GrowthBook-read overrides: coworkKappa `123929380`, coworkArtifacts `2940196192`, coworkAutoModeAlwaysAllowOverride `4200321681` (all three via the yukonSilver-gated `NBn(()=>fx(id))`), sideSessions `2371478310` (`DV(()=>qBn("sideSessions",()=>fx("2371478310")))`), ccdGitEngine + sessionPrOwnership `959099749` (`DV(RB)`), wslForkSession `3724674924` (`DV(YLn)`; static entry `{status:"unavailable"}`, Windows-only feature so inert on Linux even when the flag is ON), **telescopeBridge `2864556627`** (`DV(LB)`, new in v2.2553.0), **ccdConnectorTools `4036648294`** (`DV(ILn)` = not-3p AND `px("4036648294",!0)`, new in v2.2553.0), **coworkCopperHeron `2661075028`** (`bBn(Xz)` where `Xz(){return Yz()?fx("2661075028"):!1}` - it needs watch-record enabled first, and watch-record is darwin/win32 only, so **inert on Linux**, new in v2.2553.0), **chillingSlothSshPuttyKeyConversion** (`IBn()` = `DV(()=>convertsPuttyKeys()&&selectSshTransport()==="openssh")`, no flag, new in v2.2553.0); `coworkWatchers` reads the scheduled-tasks module's `watchersEnabled()` (a config callback, not a direct flag read). **`violinBow` is `DV(vRn)` where `function vRn(){return!1}`** (was `Yz(Xwn)`/`kB(Ibn)`/`aB(Han)`/`pB(J2t)`/`dR(UYt)`) and **`violinBowHomeSettings` is `PBn(){return{status:"unavailable"}}`** (was `cDn()`/`MSn()`) - both hardcoded off, no flag, so they resolve `{status:"unavailable"}` on every platform (a `ViolinBowDisabledError` class exists for sessions that request it). **`computerUseAppScoped`** resolves through `VBn()` -> `RBn()` -> `qz()` (was `pDn()` -> `uDn()`), which is macOS 15+ only, so it is **unsupported on Linux**; `VBn()` waits 5s + GrowthBook settled + up to 3s for a network fetch via `onGrowthBookNetworkFetch` when online, and records the resolved status in a Set consumed by the change observer `XBn()`. **`epitaxyMcpApps` is a plain static `gV`** (always supported; flag `3516166472` is gone from the bundle) and **`chillingSlothSshWorktreeLocation` is static-only `jzn()` (was `oEn()`/`Ixn()`)** - supported unless the managed `workspace.allowedFolders` list is set (`disabled_by_enterprise`); flag `1315974108` is gone. `markTaskComplete` was removed in v1.17282.0; `launch` left the merger for the static registry (observed v1.26832.0). One destructured slot is dead in v2.2553.0: `f` takes `FBn()` (`{status:"unavailable"}`) and is never read into `v`. Three further `Promise.all` slots (`vV()` = overlay/virtualization probes (was `Wz()`/`TB()`), and the two `primeManagedPreviewPolicy` probes) are awaited but not destructured.
3. **IPC handler** - Calls merger, validates against schema, sends to renderer

**Reader identity is greppable, don't guess it.** The GrowthBook chunk (`index.chunk-BHnyA0sz.js` in v2.2553.0, `index.chunk-EgDgo76G.js` in v1.49585.0, `index.chunk-DrnJEXHK.js` in v1.46388.2, `index.chunk-Ci77nY41.js` in v1.40609.0, `index.chunk-DkKx6nb2.js` in v1.37937.0, `index.chunk-RiH_RK8u.js` in v1.34493.1, `index.chunk-CdfeLm1B.js` in v1.32885.1, `index.chunk-BFWQf1ai.js` in v1.32352.1, `index.chunk-BzNP_oYx.js` in v1.30096.1) ends its module with an export map that pairs the readable API name to that release's minified symbol:

```javascript
// v2.2553.0 (index.chunk-BHnyA0sz.js)
e.r({areFeaturesLoaded:()=>tx,getFeatureValue:()=>dx,getParsedFeatureValueForKey:()=>vx,
     growthbookEmitter:()=>Lb,initGrowthBook:()=>_Tt,isFeatureEnabled:()=>fx,
     isFeatureEnabledWithDefault:()=>px,isGrowthBookFreshForCurrentAccount:()=>mx,
     isGrowthBookFreshWithin:()=>hx,observeFeatureGate:()=>ox,onFeatureChange:()=>ax,
     onGrowthBookFreshChange:()=>gx,onGrowthBookNetworkFetch:()=>_x,
     peekFeatureGate:()=>sx,refreshGrowthBook:()=>ix,waitForGrowthBookReady:()=>nx,
     waitForGrowthBookSettled:()=>rx,withGateRefresh:()=>yTt})
// v1.49585.0 (index.chunk-EgDgo76G.js)
e.r({areFeaturesLoaded:()=>myt,getFeatureValue:()=>qx,getParsedFeatureValueForKey:()=>Qx,
     growthbookEmitter:()=>Dx,initGrowthBook:()=>fyt,isFeatureEnabled:()=>Jx,
     isFeatureEnabledWithDefault:()=>Yx,isGrowthBookFreshForCurrentAccount:()=>Xx,
     isGrowthBookFreshWithin:()=>wyt,observeFeatureGate:()=>Gx,onFeatureChange:()=>Wx,
     onGrowthBookFreshChange:()=>Zx,onGrowthBookNetworkFetch:()=>Tyt,
     peekFeatureGate:()=>gyt,refreshGrowthBook:()=>Ux,waitForGrowthBookReady:()=>Vx,
     waitForGrowthBookSettled:()=>Hx,withGateRefresh:()=>hyt})
// v1.46388.2 (index.chunk-DrnJEXHK.js)
e.r({areFeaturesLoaded:()=>mS,getFeatureValue:()=>CS,getParsedFeatureValueForKey:()=>OS,
     growthbookEmitter:()=>Xx,initGrowthBook:()=>evt,isFeatureEnabled:()=>wS,
     isFeatureEnabledWithDefault:()=>TS,isGrowthBookFreshForCurrentAccount:()=>ES,
     isGrowthBookFreshWithin:()=>lvt,observeFeatureGate:()=>yS,onFeatureChange:()=>vS,
     onGrowthBookFreshChange:()=>DS,onGrowthBookNetworkFetch:()=>uvt,
     peekFeatureGate:()=>rvt,refreshGrowthBook:()=>_S,waitForGrowthBookReady:()=>hS,
     waitForGrowthBookSettled:()=>gS,withGateRefresh:()=>nvt})
// v1.40609.0 (index.chunk-Ci77nY41.js): isFeatureEnabled HS, isFeatureEnabledWithDefault US,
//   getFeatureValue VS, getParsedFeatureValueForKey KS, onFeatureChange IS, observeFeatureGate LS,
//   peekFeatureGate bdt
// v1.37937.0 (index.chunk-DkKx6nb2.js): isFeatureEnabled Xw, isFeatureEnabledWithDefault Zw,
//   getFeatureValue Yw, getParsedFeatureValueForKey nT, onFeatureChange Hw, observeFeatureGate Uw,
//   peekFeatureGate Pat
```

Grep `isFeatureEnabled:\(\)=>` first; everything else follows from that block. New exports in v1.32352.1: **`isFeatureEnabledWithDefault`** (`$ct(id,dflt)` - boolean read with an explicit fallback, e.g. `$ct(\`3018088575\`,!0)`), `isGrowthBookFreshForCurrentAccount`, `onGrowthBookFreshChange`. New exports in v1.37937.0: **`peekFeatureGate`** (`gyt` in v1.49585.0, `rvt` in v1.46388.2), **`onGrowthBookNetworkFetch`** (`Tyt` / `uvt` - the one-shot network-fetch listener the tray/poll config uses, and since v1.49585.0 also the Cowork local-tasks kill-switch latch) and **`withGateRefresh`** (`hyt` / `nvt`). No export added or removed in v1.40609.0, v1.46388.2, v1.49585.0 or v2.2553.0 (17 exports). **Reader shapes** - bare in the GrowthBook chunk, module-qualified elsewhere (the import alias varies per chunk):

| Role | Bare (v2.2553.0) | Dotted (v2.2553.0) | v1.49585.0 (bare/dotted) | v1.46388.2 (bare/dotted) | v1.40609.0 (bare/dotted) | v1.37937.0 (bare/dotted) | v1.34493.1 (bare/dotted) | v1.32885.1 (bare/dotted) | v1.32352.1 (bare/dotted) | v1.30096.1 (bare/dotted) |
|------|------------------|---------------------|--------------------------|--------------------------|--------------------------|--------------------------|--------------------------|--------------------------|--------------------------|--------------------------|
| boolean | `fx(id)` | `.bI(id)` | `Jx` / `.pk` | `wS` / `.aD` | `HS` / `.yC` | `Xw` / `.Gx` | `XS` / `.Sb` | `Iw` / `.Ey` | `KE` / `.ty` | `AI` / `.Qu` |
| boolean with default | `px(id,dflt)` | `.xI(id,dflt)` | `Yx` / `.mk` | `TS` / `.oD` | `US` / `.bC` | `Zw` / `.Kx` | `Yit` / `.Cb` | `Uit` / - | `$ct` / - | - (new export) |
| value with default | `dx(id,dflt)` | `._I(id,dflt)` | `qx` / `.uk` | `CS` / `.nD` | `VS` / `.gC` | `Yw` / `.Hx` | `YS` / `.yb` | `Fw` / `.Cy` | `GE` / `.Qv` | `kI` / `.Yu` |
| keyed config value | `vx(id,key,dflt,zodType)` | `.vI(id,key,dflt,zodType)` | `Qx` / `.dk` | `OS` / `.rD` | `KS` / `._C` | `nT` / `.Ux` | `eC` / `.bb` | `zw` / `.wy` | `XE` / `.$v` | `NI` / `.Xu` |
| change listener | `ax(id,cb)` | `.TI(id,cb)` | `Wx` / `._k` | `vS` / `.lD` | `IS` / `.CC` | `Hw` / `.Yx` | `WS` / `.Eb` | `Aw` / `.ky` | `RE` / `.iy` | `wI` / `.td` |
| observe gate | `ox(id,cb)` | `.wI(id,cb)` | `Gx` / `.gk` | `yS` / `.cD` | `LS` / `.SC` | `Uw` / `.Jx` | `GS` / `.Tb` | - | - | - |

(In v2.2553.0: `areFeaturesLoaded` = `tx` / `.gI`, `isGrowthBookFreshForCurrentAccount` = `mx` / `.SI`, `waitForGrowthBookSettled` = `rx` / `.kI`, `onGrowthBookFreshChange` = `gx` / `.EI`, `refreshGrowthBook` = `ix` / `.DI`, `waitForGrowthBookReady` = `nx` / `.OI`, `withGateRefresh` = `yTt` / `.AI`, `growthbookEmitter` = `Lb` / `.Ft`, `isGrowthBookFreshWithin` = `hx` / `.CI`; `peekFeatureGate` (`sx`), `onGrowthBookNetworkFetch` (`_x`) and `initGrowthBook` (`_Tt`) have no dotted re-export. In v1.49585.0: `areFeaturesLoaded` = `myt` / `.lk`, `isGrowthBookFreshForCurrentAccount` = `Xx` / `.hk`, `waitForGrowthBookSettled` = `Hx` / `.xk`, `onGrowthBookFreshChange` = `Zx` / `.vk`, `refreshGrowthBook` = `Ux` / `.yk`, `waitForGrowthBookReady` = `Vx` / `.bk`, `withGateRefresh` = `hyt` / `.Sk`; `peekFeatureGate` (`gyt`), `onGrowthBookNetworkFetch` (`Tyt`) and `isGrowthBookFreshWithin` (`wyt`) have no dotted re-export. In v1.46388.2: `areFeaturesLoaded` = `mS` / `.tD`, `isGrowthBookFreshForCurrentAccount` = `ES` / `.sD`, `waitForGrowthBookSettled` = `gS` / `.pD`, `onGrowthBookFreshChange` = `DS` / `.uD`, `refreshGrowthBook` = `_S` / `.dD`, `waitForGrowthBookReady` = `hS` / `.fD`, `withGateRefresh` = `nvt` / `.mD`; `peekFeatureGate` (`rvt`), `onGrowthBookNetworkFetch` (`uvt`) and `isGrowthBookFreshWithin` (`lvt`) have no dotted re-export. In v1.37937.0: `observeFeatureGate` = bare `Uw` / dotted `.Jx`, `areFeaturesLoaded` = `Lw` / `.Vx`, `isGrowthBookFreshForCurrentAccount` = `Qw` / `.qx`, `waitForGrowthBookSettled` = `zw` / `.Qx`, `onGrowthBookFreshChange` = `eT` / `.Xx`, `refreshGrowthBook` = `Bw` / `.Zx`, `waitForGrowthBookReady` = `Rw` with **no dotted re-export** (nor do `isGrowthBookFreshWithin`, `onGrowthBookNetworkFetch`, `peekFeatureGate` and `withGateRefresh`). In v1.34493.1 these were `GS`/`.Tb`, `BS`/`.vb`, `ZS`/`.wb`, `HS`/`.kb`, `$S`/`.Db`, `US`/`.Ob`. The dotted names are `Object.defineProperty(exports,"<name>",...)` re-exports on the same chunk - grep `exports,"XX",{enumerable:!0,get:function(){return <bare>}` to rebuild the map. Older columns live in the version-history table.)

`Bm()` listener, `Pr()` multi-key reader, `Lh()` single-value reader names are v1.18286-era; re-verify per chunk. Since v1.26832.0 several flag IDs are **hoisted into module-scope consts** (`c=\`1291166712\``, `Q=\`2358734848\``) and only the const is passed to the reader - a call-shaped `FN("digits")` grep misses them; sweep `[\w$]+=[\`"]\d{6,10}[\`"]` too, or just diff every quoted 6-10 digit literal across the whole bundle.

**Our override layer (add_growthbook_overrides.nim, since 2026-07-11):** all GrowthBook load paths (network fetch `/api/desktop/features`, encrypted `fcache` disk cache, deployment-mode hardcoded set) funnel through a single features-store setter (**`RZt(e,t,n=null){X_=t,cZt=n;let r=Y_;Y_=NZt(e);...}` in v6.28899.2, chunk `index.chunk-CMMDcOF6.js`** - store `Y_`, source tag `X_`, and a new third parameter, the account/org identity the payload was fetched for (`cZt`, default `null`), stored with a comma; transform `NZt` unchanged in role; the regex accepts the optional `x=null` parameter and the extra store. Earlier: **`cTt(e,t){Hb=t;let n=Vb;Vb=rTt(e);...}` in v2.2553.0, chunk `index.chunk-BHnyA0sz.js`** - store `Vb`, source tag `Hb`, transform `rTt` (still the deployment-mode `hardcodedMainGrowthBookFeatures()` + `growthBookRemoteAllowedKeys()` filter, whose hardcoded map is `_Pt(...)` and whose allowed-keys set is `vPt`); was `nyt(e,t){Mx=t;let n=jx;jx=Zvt(e);...}` in v1.49585.0 (chunk `index.chunk-EgDgo76G.js`, store `jx`, tag `Mx`, transform `Zvt`), `G_t(e,t){tS=t;let n=eS;eS=B_t(e);...}` in v1.46388.2 (`index.chunk-DrnJEXHK.js`, store `eS`, tag `tS`, transform `B_t`), `ldt`/store `vS`/tag `yS`/transform `idt` in v1.40609.0 (`index.chunk-Ci77nY41.js`) and `Dat(e,t){bw=t;let n=yw;yw=Cat(e);...}` in v1.37937.0 (`index.chunk-DkKx6nb2.js`, store `yw`, source tag `bw`); there is no dirty flag and the stored map funnels through the TRANSFORM (`Cat(e)` in v1.37937.0), which is the deployment-mode hardcoded-features filter (`hardcodedMainGrowthBookFeatures()` + `growthBookRemoteAllowedKeys()`) that used to be a separate load path calling the setter - so the patch wraps the transform CALL, not the raw parameter, to keep overrides winning over the hardcoded set. Was `Fit(e,t){OS=t;let n=DS;DS=jit(e);...}` (store `DS`, source tag `OS`, chunk `index.chunk-RiH_RK8u.js`) in v1.34493.1, `Mit(e){let t=gw;gw=e,_w=!0;...}` in v1.32885.1, `qct`/store `bE`/dirty `xE` in v1.32352.1, `KMt`/store `dI`/dirty `fI` in v1.30096.1, `Gk`/store `xk`/dirty `Sk` in v1.28929.0, `tS`/store `Mx`/dirty `Nx` in v1.26832.0, `HVe`/`Ys`/`CS` in v1.21459.0, `hTt`/store var `lf` in v1.19367.0-v1.20186.1 - anchored by the log string `"[growthbook] loaded %d features (%d changed)"`). The patch hooks its head to merge the `growthbookOverrides` map from `<userData>/claude-desktop-bin.jsonc` (primary, auto-created commented template) and legacy `<userData>/claude-desktop-bin.json` (both JSONC-parsed; `.jsonc` wins per key; same shared config file as custom themes) over the loaded map on a shallow copy. Effective layering: user JSON override > server GrowthBook > (separately) our call-site force rewrites, which bypass the store entirely and are NOT affected by the JSON file. Readers consume `Ys[id].on` (boolean, `ht()` in v1.21459.0, was `At()`/`rt()`) and `Ys[id].value` (value flags, `ga()`/`Vr()`); overrides write `{on, value, source:"cdb-override"}`.

Feature name strings (`chillingSlothFeat`, `louderPenguin`, etc.) are runtime IPC identifiers, **not minified** - they are stable pattern anchors.

## All Features (30 listed; `markTaskComplete` removed in v1.17282.0)

| # | Feature | Function | Gate | Purpose |
|---|---------|----------|------|---------|
| 1 | `nativeQuickEntry` | `f7i()` | `platform !== "darwin"` + macOS >= 13 | Native Quick Entry (macOS only) |
| 2 | `quickEntryDictation` | `p7i()` | `platform !== "darwin"` + macOS >= 14.0 + mic | Quick Entry dictation |
| 3 | `customQuickEntryDictationShortcut` | direct value `gK` | None | Custom dictation shortcut value |
| 4 | `plushRaccoon` | `PM(() => gK)` | **PM() production gate** | Custom dictation shortcut (dev-gated) |
| 5 | `quietPenguin` | `PM(M7i)` | **PM()** + inner `M7i()` returns supported on darwin | Code-related feature (dev-gated) |
| 6 | `louderPenguin` | `await T7i()` in SIA only | **async override** in SIA; platform gate (darwin/win32) + GrowthBook `4116586025` | **Code tab** |
| 7 | `chillingSlothFeat` | `m7i()` | darwin\|\|win32 variable check (`P3`) | Local Agent Mode / Cowork |
| 8 | `chillingSlothEnterprise` | `w7i()` | Org config check | Enterprise disable for Claude Code |
| 9 | `chillingSlothLocal` | `D7i()` | **None** (always supported) | Local sessions |
| 10 | `chillingSlothPool` | ~~GrowthBook `1992087837`~~ | ~~GrowthBook flag gate~~ | **REMOVED in v1.28929.0** - gone from the static registry and the Zod schema. Flag `1992087837` survives as the CC worktree warm-pool `isEnabled` gate (`reapAfterMs`/`maxWarm` prefs). enable_local_agent_mode Patch 3 injected a vestigial `chillingSlothPool:{status:"supported"}` for one release (harmless - the schema is a non-strict zod object, so unknown keys pass `safeParse`); **the key was dropped in v1.30096.1**, so Patch 3 now overrides 6 features, not 7. Was: concurrent session pooling (new in v1.4758.0). |
| 11 | `yukonSilver` | `TVA()` | Platform/arch gate + org config (has native Linux support!) | Secure VM |
| 12 | `yukonSilverGems` | `rSe()` | Depends on `yukonSilver` (`TVA()`) | VM extensions |
| 13 | `yukonSilverGemsCache` | `rSe()` | Depends on `yukonSilver` (`TVA()`) | VM extensions cache |
| 14 | `wakeScheduler` | `PM(F7i)` | **PM() gate** + `platform !== "darwin"` + macOS >= 13.0 | macOS Login Items / wake scheduling |
| 15 | `desktopTopBar` | `k7i()` | **None** (always supported) | Desktop top bar |
| 16 | `ccdPlugins` | `gK` (constant) | **None** (always supported) | CCD Plugins UI (Add plugins, Browse plugins) |
| 17 | `computerUse` | `v7i()` | Set-based check on `process.platform` | Computer use feature flag (**patched for Linux** via Set modification) |
| 18 | `coworkKappa` | static: `O7i()` (unavailable) + async in SIA | Depends on yukonSilver + GrowthBook `123929380` | Memory consolidation - `consolidate-memory` skill |
| 19 | `coworkArtifacts` | static: `x7i()` (unavailable) + async in SIA | Depends on yukonSilver + GrowthBook `2940196192` | **Cowork artifacts** - artifact rendering in cowork sessions |
| 20 | `markTaskComplete` | ~~static + async in merger~~ | ~~yukonSilver + GrowthBook `3732274605`~~ | **REMOVED in v1.17282.0** — gone from the static registry, the async merger, the Zod schema, and the force-ON defaults map. Was: task-completion ("mark tasks as done"), GrowthBook `3732274605`. Row kept for history. |
| 21 | `framebufferPreview` | `b7i()` | **PM() production gate** + GrowthBook `1928275548` | VNC framebuffer preview (dev-gated) |
| 22 | `iosSimulator` | `PM(iSe)` | **PM() production gate** + macOS-only | iOS Simulator integration (dev-gated + macOS-only) |
| 23 | `androidEmulator` | `PM(iSe)` | **PM() production gate** + macOS-only | Android Emulator integration (dev-gated + macOS-only; inner function `iSe` unchanged) |
| 24 | `grandPrix` | `L7i()` | darwin-only, checks connected device pairs + `mxi()` gate | Device pairing (macOS-only) |
| 25 | `tearOffHalo` | `G7i()` | macOS >= 13 only | Tear-off halo overlay behind controlled windows (uses `@ant/claude-swift`) |
| 26 | `grandPrixRequest` | `U7i()` | `Gxi()` - darwin only + service requests | GrandPrix service request availability |
| 27 | `bootstrapConfig` | `PM(()=>gK)` | **PM() production gate** | Bootstrap config access (dev-gated) |
| 28 | `chillingSlothSshShell` | `V3e()` → `{status:"supported"}` | **None** (no platform gate) | **SSH shell for Code/Cowork** (new in v1.17282.0; same `V3e()` getter as `chillingSlothFeat`, always supported) |
| 29 | `coworkWatchRecord` | `yHt()` | **darwin-only** (`process.platform!=="darwin"` → `{status:"unsupported", reason:"Watch-record is not available on this platform"}`) | Screen / watch-record (macOS only → **unsupported on Linux**). Async override in `Yue` (new in v1.17282.0) |
| 30 | `spaceMemoryBridge` | `rt("1197768857")?Ed:{status:"unavailable"}` | GrowthBook `1197768857` (no platform check) | **Space memory bridge** — read/index space memory (new in v1.17282.0) |
| - | *(async overrides in the merger as of v1.28929.0: `louderPenguin`, `coworkKappa`, `coworkArtifacts`, `coworkAutoModeAlwaysAllowOverride` (`4200321681`), `epitaxyMcpApps`, `coworkWatchRecord`, `coworkWatchers`, `ccdGitEngine` (`959099749`))* | See rows 6, 18-19, `epitaxyMcpApps`, 29 | async overrides in merger | `markTaskComplete` removed in v1.17282.0; `launch` moved to the static registry (observed v1.26832.0); `deterministicCreatePr` removed in v1.28929.0 (slot replaced by `ccdGitEngine`) |

## The Production Gate `mV()` (was `Vz()` in v1.49585.0, `SB()` in v1.46388.2, `eB()` in v1.40609.0, `cB()` in v1.37937.0, `sR()` in v1.34493.1, `IH()` in v1.32885.1, `KB()` in v1.32352.1, `YV()` in v1.30096.1, `LM()` through v1.28929.0, `gM()` in v1.15962.x, `HR()` in v1.15200.0, historically `PM()`/`Nb()`/`DT()`/`MW()`)

In v2.2553.0: `function mV(e){return a.app.isPackaged?{status:"unavailable"}:e()}` (electron var `a`, unchanged shape).
In v1.49585.0: `function Vz(e){return o.app.isPackaged?{status:"unavailable"}:e()}` (electron var `o`).
In v1.46388.2: `function SB(e){return o.app.isPackaged?{status:"unavailable"}:e()}` (electron var `o`, unchanged shape, plain double quotes again).
In v1.40609.0: ``function eB(e){return o.app.isPackaged?{status:`unavailable`}:e()}``.
In v1.37937.0: ``function cB(e){return o.app.isPackaged?{status:`unavailable`}:e()}`` (electron var `o`, unchanged shape).
In v1.34493.1: ``function sR(e){return o.app.isPackaged?{status:`unavailable`}:e()}``.
In v1.30096.1: ``function YV(e){return o.app.isPackaged?{status:`unavailable`}:e()}`` (electron var `o`).

```javascript
function LM(A){return sA.app.isPackaged?{status:"unavailable"}:A()}
```

In production builds (`app.isPackaged === true`), PM() returns `{status:"unavailable"}` **without calling** the wrapped function. Only in development builds does it call `e()`.

**Features gated by the production gate (v2.2553.0):** `plushRaccoon`, `quietPenguin`, `wakeScheduler`, `framebufferPreview`, `rubberDuck` (new in v1.40609.0, `xBn(){return mV(()=>({status:"unavailable"}))}` in v2.2553.0 - dev-gated AND hardcoded unavailable) and `surfaceTogglesPreview`. **`iosSimulator`, `iosSimulatorH264`, `iosSimulatorAccessibilityReader` and `androidEmulator` left the gate in v2.2553.0**: the three iOS entries share `EBn()`, which returns a plain `{status:"unsupported",reason:"iOS Simulator panel requires macOS",unsupportedCode:"unsupported_platform"}`, and `androidEmulator` is `DBn()` = the `1118714395` device-companion flag with no production gate. **`bootstrapConfig` left the gate in v1.37937.0** - it is a plain always-supported entry (`bootstrapConfig:gV`), and `surfaceTogglesPreview` took its place (`mV((()=>gV))`)

Note: `louderPenguin` is no longer in the static registry at all. It exists only in the async merger, which has its own platform gate (darwin/win32 only) + server feature flag check via GrowthBook `4116586025`. `operon` has been completely removed in v1.6608.0. `coworkKappa`, `coworkArtifacts`, and `coworkWatchRecord` are async-only: static returns unavailable, async checks GrowthBook flags (`coworkWatchRecord` is darwin-only via `yHt()`). **`markTaskComplete` was removed entirely in v1.17282.0** — it is no longer a static entry or an async override. `chillingSlothPool` is GrowthBook-gated directly in the static registry.

This is why patching the inner functions alone is insufficient - PM() never calls them in packaged builds.

## The Three Layers

### Layer 1: Static Registry (`TV()` in v2.2553.0, was `Jz()` in v1.49585.0, `OB()` in v1.46388.2, `iB()` in v1.40609.0, `fB()` in v1.37937.0, `uR()` in v1.34493.1; the sketch below uses the older `Np()`/`PM()` names)

```javascript
function Np(){
  return{
    nativeQuickEntry:...,
    quickEntryDictation:...,
    customQuickEntryDictationShortcut:...,
    plushRaccoon:PM(()=>...),
    quietPenguin:PM(...),
    chillingSlothFeat:...,             // darwin||win32 variable check (P3)
    chillingSlothEnterprise:...,
    chillingSlothLocal:...,
    chillingSlothPool:...,             // GrowthBook 1992087837 gate
    yukonSilver:...,
    yukonSilverGems:...,
    yukonSilverGemsCache:...,
    wakeScheduler:PM(...),
    desktopTopBar:...,
    ccdPlugins:...,                    // constant {status:"supported"}
    computerUse:...,                   // Set-based gate, "linux" added by patch
    coworkKappa:...,                   // always unavailable (async-only)
    coworkArtifacts:...,               // always unavailable (async-only)
    // markTaskComplete: REMOVED in v1.17282.0 (was always-unavailable async-only)
    coworkWatchRecord:...,             // always unavailable static; darwin-only async override (yHt())
    chillingSlothSshShell:...,         // V3e() -> {status:"supported"}, no gate
    spaceMemoryBridge:...,             // GrowthBook 1197768857 gate
    framebufferPreview:PM(...),        // dev-gated + GrowthBook 1928275548
    iosSimulator:PM(...),              // dev-gated + macOS-only
    androidEmulator:PM(...),           // dev-gated + macOS-only
    grandPrix:...,                     // macOS-only, checks device pairs via L7i()
    tearOffHalo:...,                   // macOS >= 13 only
    grandPrixRequest:...,              // darwin only + service requests
    bootstrapConfig:PM(()=>...),       // dev-gated
  }
}
```

Returns 26 features synchronously. Features wrapped by `PM()` are always `{status:"unavailable"}` in packaged builds.

### Layer 2: Async Merger (`Ybi(e)` in v6.28899.2, whose return is now `return await _mi(),KR()!==Te&&Tz()&&Ez(),{...Cz(),...we}}`; `QBn(e)` in v2.2553.0; was `xDn(e)` in v1.49585.0, `WSn(e)` in v1.46388.2, `oB(e)` in v1.40609.0, `mB(e)` in v1.37937.0, `wZt` in v1.34493.1, `u4t` in v1.32885.1, `C9t` in v1.32352.1, `nH` in v1.30096.1, `We` in v1.26832.0-v1.28929.0, `Yue`, `HSA` in v1.15962.x, `UcA` in v1.8089.1, `woA` in v1.7196.0)

```javascript
const Yue=async()=>{
  const[A,e,t,r,i]=await Promise.all([
    wen(),                       // louderPenguin
    p6e(()=>et("123929380")),    // coworkKappa
    p6e(()=>et("2940196192")),   // coworkArtifacts
    Pue(()=>et("3516166472")),   // epitaxyMcpApps
    Den()                        // coworkWatchRecord (darwin-only via yHt())
  ]);
  // a 6th Promise.all slot (pt().overlayApplied()) is consumed separately, not in n
  const n={louderPenguin:A,coworkKappa:e,coworkArtifacts:t,epitaxyMcpApps:r,coworkWatchRecord:i};
  return{...sM(),...n}
};
```

Uses `Promise.all` to parallelize the async overrides, then spreads `sM()` and applies `n` (5 overrides). louderPenguin (`wen()`) checks platform (darwin/win32) then server feature flag `4116586025`. The `p6e()` helper checks yukonSilver first, waits 5 seconds, then checks the respective GrowthBook flag. `coworkWatchRecord` (`Den()` → `yHt()`) is darwin-only — unsupported on Linux. **`markTaskComplete` was removed in v1.17282.0** — its former `p6e(()=>et("3732274605"))` slot and `markTaskComplete:i` override are both gone. **`operon` was removed in v1.6608.0.**

**v1.1.3770 → v1.1.3918 changes:**
- `chillingSlothEnterprise` moved from async-only (mC) to static (Fd)
- `yukonSilver`/`yukonSilverGems` async overrides removed (static values in Fd sufficient)
- `louderPenguin` removed from Fd entirely (only exists in mP)
- `ccdPlugins` inlined as `nU` (was `...Kf()` spread)

**v1.1.4173 → v1.1.4328 changes:**
- No structural changes; all 13 features identical
- `formatMessage` calls now include `id` field (i18n improvement)
- Function renames only: Fd→nh, mP→rO, o_e→Ebe

**v1.1.6041 → v1.1.7053 changes:**
- **New feature: `floatingAtoll`** added to static registry (always `{status:"unavailable"}` — disabled for all platforms)
- Function renames: nh→Kh, rO→$M, Ebe→Qwe, J5→K9
- Gate function renames: CMt→BBt, $Mt→UBt, MMt→KBt, TMt→qBt, kMt→jBt, IMt→zBt, NDe→BFe, BMt→e3t, LMt→JBt, FMt→QBt
- No structural changes to the 3-layer architecture

**v1.1.7053 → v1.1.7464 changes:**
- No structural changes to feature flag architecture — same 14 features, same 3-layer system
- Function renames: Kh→rp, $M→zM, Qwe→$Se, K9→oq
- Gate function renames: BBt→A5t, UBt→C5t, KBt→N5t, qBt→T5t, jBt→$5t, zBt→I5t, BFe→_Fe, e3t→j5t, JBt→L5t, QBt→U5t, YBt→F5t
- New Dispatch infrastructure: sessions-bridge, environments API, remote session control (separate from feature flags — gated by GrowthBook flags `3572572142` and `2216414644`)
- New upstream features: SSH remote CCD, Scheduled Tasks, Teleport to Cloud, Git/PR integration, DXT extensions

**v1.1.7464 → v1.1.7714 changes:**
- **New feature: `yukonSilverGemsCache`** added to static registry (mirrors `yukonSilverGems`, depends on `_Be()`)
- Function renames: rp→fp, zM→cN, $Se→r1e, oq→xq
- Gate function renames: A5t→sUt, C5t→aUt, N5t→pUt, T5t→cUt, $5t→oUt, I5t→lUt, _Fe→_Be, j5t→n1e, L5t→gUt, U5t→_Ut, F5t→yUt
- GrowthBook flag function renamed: Jr→Vr (same semantics, `\w+` patterns handle this)
- Logger variable renamed: T→C (fixed in `fix_dispatch_linux.py`)
- New `uUt()` platform gate function called by `_Be()` (yukonSilver)
- `computer-use-server.js` removed from app root (**breaking** for computer-use on Linux)
- `claude-native-binding.node` now bundled inside app.asar (handled by existing shim)
- Two Linux guards removed upstream: `isStartupOnLoginEnabled()` and auto-updater (both gracefully degrade)
- New Quick Entry position-save/restore system (`T7t()`) — patched to always use cursor display

**Because spread applies earlier properties first, later properties win.** This is how our Linux patch works - we append overrides after the last async property so they take precedence over gate-blocked values from `...Np()`.

### Org-Level Settings

Feature flags can also be affected by organization-level admin settings:

- **"Skills" toggle** in org admin → controls SkillsPlugin availability. When disabled, SkillsPlugin returns 404, causing the renderer to hide plugin UI buttons (Add plugins, Browse plugins). This is independent of `ccdPlugins` — the feature flag can be `{status:"supported"}` but the UI still won't show if the org disables Skills.
- **`chillingSlothEnterprise`** → org-level disable for Claude Code. When the org config disables it, the Code tab disappears regardless of other feature flags.
- **Org restrictions** (v3.1623.0, GrowthBook `3215533343`, honored only with GrowthBook source `override`; kill switch `2368147223`) → can switch off auto-updates, local MCP, desktop extensions and the extension directory, and limit the allowed folders. The folder list is read from the payload's `mac` key on every OS, Linux included. Details under "New Flags in v3.1623.0".

### Layer 3: IPC Handler

Calls the merger, validates the result against a Zod schema, and sends it to the renderer process via IPC. The renderer uses these flags to conditionally render UI elements (e.g., Chat|Code toggle).

## Startup PATH narrowing (new in v4.23118.0; names as of v4.23118.1)

Upstream narrows `process.env.PATH` at startup. It first shipped in v4.23118.0 (`CLAUDE_DESKTOP_STARTED_PATH` occurs 0 times in the whole `app.asar` of v3.6556.2, v4.29.0, v4.4212.0 and v4.16336.0) and is unchanged in v4.23118.1. All minified names below are as of v4.23118.1.

- **Where:** `index.pre.js` top level (the asar `main`), unconditional (no platform gate), long before `require("./index.js")` at the end of that file and before `app` is ready: `process.env.NoDefaultCurrentDirectoryInExePath="1",cse({lstat:e=>g.default.lstatSync(e),assertWritable:e=>g.default.accessSync(e,g.default.constants.W_OK)})`. A second copy of the module lives in the main chunk `index.chunk-k6x_9PBk.js` (`I_t` narrow, `L_t` restore, `yg` started PATH (exported `dct`), `R_t` started env (exported `uct`)).
- **Narrowed PATH** = trusted `/usr/local/bin`, `/usr/local/sbin`, then always `/usr/bin:/bin:/usr/sbin:/sbin:/snap/bin:/run/current-system/sw/bin:/run/current-system/profile/bin` (the base list is not checked for existence or trust). Trust rule `O7(dir)`: `lstat` says directory (a symlink fails), `uid===0`, and `access(W_OK)` fails with `EACCES` or `EROFS`. The `/usr/local` pair is considered only when `/usr/local` itself passes, then each entry is checked on its own; running as root trusts nothing under `/usr/local`. Per-user dirs (`~/.local/bin`, `~/bin`, nvm, cargo, Nix `/etc/profiles/per-user/...`) are always dropped.
- **Env:** `CLAUDE_DESKTOP_NARROWED_PATH` holds the narrowed value, `CLAUDE_DESKTOP_STARTED_PATH` the launch PATH. STARTED survives relaunches: if `PATH` already equals `CLAUDE_DESKTOP_NARROWED_PATH`, the inherited STARTED value is kept. Neither variable is scrubbed, so every child inherits both.
- **Kill switch `1358805273`:** `function rho(){Cx((()=>{gx("1358805273")==="off"?L_t():I_t()}))}`. A served OFF (source `defaultValue`/`force`/`experiment`) restores STARTED; on/absent re-narrows from `CLAUDE_DESKTOP_NARROWED_PATH` (keeping only the `/usr/local` entries already in it). `Cx` re-runs it after every GrowthBook network fetch. A local override (source `cdb-override`) never reads as "off".
- **Helpers that hand the started PATH (or more) back:** `yg()`/`dct` = STARTED PATH; `R_t()`/`uct` = `process.env` with PATH = STARTED. `allPaths()` (`Dg`, exported `$st`, namespace `tct`) = union of the login-shell PATH (`getExtractedShellPath`), globbed well-known dirs (`Bvt`: nvm, Homebrew, `/usr/local/bin`, cargo, go, bun, deno, `~/.local/bin`, `~/bin`, volta, asdf, pyenv, rbenv, `~/.nix-profile/bin`, `/etc/profiles/per-user/$USER/bin`, `/run/current-system/sw/bin`, `/nix/var/nix/profiles/default/bin`, `/usr/bin`) and STARTED. `Wvt` (exported `Xst`) = the given PATH (STARTED when it equals `process.env.PATH`) plus missing `allPaths()` entries; it feeds `qvt` (exported `Qst`, spawn) and `Jvt` (`utilityProcess.fork`).
- **Callers that get the wide PATH:** Code-session CLI env (`d3(n,{PATH:await _Ba(e.shellPath??await getShellPath())})`, `_Ba` = the "PATH floor" adding `allPaths()`; `getShellPath` = login-shell PATH, else STARTED); terminal panes (`buildTerminalParityEnv`/`buildInteractiveShellEnv` start from `uct()`); the login-shell extractor worker (forked with `env:t.uct()`); stdio MCP servers (`PATH=allPaths().join(":")`); the MCP node host and the custom-3P MCP host (`Jvt`); git (`resolveGitCommand` via `$st`; credential fill / ls-remote / clone via `Qst`/`Xst`); ssh (binary resolved via `allPaths`, `ssh -G` and ssh2 run with PATH = allPaths, agent probing via `uct()`); `claude sandbox` status/install; the host CLI runner; the 3P host CLI (`Qst`); hooks env (shell PATH + allPaths); Bedrock `aws sso login` (`Qst`); `gh`/`glab`/`coder`/`uv`/node/python discovery (allPaths); the adb lookup (`uct()`).
- **Still on the narrowed PATH (inherit `process.env`):** `cowork-linux-helper` (spawned with no env); `pgrep`/`ps` (pty kill and foreground probes); anything Electron spawns itself. Electron's `shell.openExternal` on Linux execvp's `xdg-open` from the live `process.env.PATH`, so it runs on the narrowed PATH; with no `xdg-open` there the launch fails silently and the promise still resolves. The Cowork VM tools are not PATH lookups: QEMU is `"/usr/bin/qemu-system-x86_64"` (aarch64 analog), firmware `/usr/share/OVMF/OVMF_CODE_4M.fd` / `OVMF_CODE.fd` (AAVMF on arm64), virtiofsd `["/usr/libexec/virtiofsd","/usr/bin/virtiofsd"]` then the bundled `resources/virtiofsd` (Ubuntu 22 only); `cowork-linux-helper` takes them as the JSON fields `qemuPath` / `virtiofsdPath` / `firmwareCodePath` (no evidence of bare-name tool execs in its `main.*` symbols; not fully verified). Desktop itself never spawns bwrap/socat (only the CLI does, under the session env above); `node`/`claude` are resolved by absolute path or `allPaths()`.
- **Our handling:** the shared lookup is `js/tool_path.js` (`globalThis.__cdbToolPath`); Computer Use has its own in `js/cu_linux_executor.js`.

## GrowthBook Flag Catalog (baseline v1.8555.2; see version-history table for current names)

#### New Flags in v6.28899.2

Audited 2026-11-21 against pristine, GPG/SHA256-verified v5.11492.5 and v6.28899.2 extracts (the v5.11492.5 concat reproduces the 879-entry template: 895 quoted literals - 16 non-template = 879, every template ID present). v6.28899.2 is a major-number bump with a big re-minify (604 -> 696 `index.chunk-*` files; Electron 45.2.1 -> 45.3.3; agent SDK 0.3.325 -> 0.3.328 single copy; bundled Claude Code 2.1.325 -> 2.1.328; `package.json` main is now `.vite/build/launcher.js`, which loads `index.pre.js`). Names as of v6.28899.2: registry `Cz()` (was `cG()`; chunk `index.chunk-CMMDcOF6.js`, which also holds the merger, the GrowthBook store and the features Zod schema), merger `Ybi(e)` (was `rEi(e)`), production gate `Kvi(e)` (was `ZW(e)`, same shape `u.app.isPackaged?{status:"unavailable"}:e()`, wraps `quietPenguin:Kvi(Kyi)` and `wakeScheduler:Kvi(ybi)`), supported const `yz` (was `$W`), readers `isFeatureEnabled` `Y` (dotted `.GEt`), `isFeatureEnabledWithDefault` `gv` (`.KEt`), `getFeatureValue` `pv` (`.BEt`), `getParsedFeatureValueForKey` `Dv` (`.HEt`), `onFeatureChange` `lv` (`.XEt`), `observeFeatureGate` `uv` (`.YEt`), `peekFeatureGate` `dv` (`.nDt`), `readBooleanFeature` `_v` (`.iDt`), `peekBooleanFeature` `vv` (`.eDt`), `peekRuledBooleanFeature` `yv` (`.rDt`), `readBooleanFeatureFromDiskCache` `nv` (`.aDt`); features-store setter `RZt(e,t,n=null){X_=t,cZt=n;let r=Y_;Y_=NZt(e);...}` (store `Y_`, source tag `X_`, transform `NZt` = the unchanged `hardcodedMainGrowthBookFeatures()` / `growthBookRemoteAllowedKeys()` filter; 3p rule tables `FHn` 294 + `IHn` 133 keyed entries, was `mkn` 215 + `hkn` 109 by the same count).

**Architecture changes:** (1) the features-store setter takes a THIRD parameter, the account/org identity the payload was fetched for (`cZt`, default `null`; read by the new export `areFeaturesFetchedFor` = `_Qt(e)`), stored next to the source tag with a comma (`X_=t,cZt=n;`) - `add_growthbook_overrides.nim` sub-patch B was re-fitted to accept the optional `x=null` parameter and the extra `,a=b` store; the hook still wraps the transform call. (2) The merger's return is now a comma sequence that re-reads the remote-file-download policy before the spread: `...},Te=KR();return await _mi(),KR()!==Te&&Tz()&&Ez(),{...Cz(),...we}}` - `enable_local_agent_mode.nim` sub-patch 3 now matches `(?:return|,){...REG(),...LOCALS}}` (still exactly one registry-verified match; the callee check is now bounded to the callee's own body). (3) Seven GrowthBook exports were added (35, was 28): `areFeaturesFetchedFor`, `getCurrentAccountOrganizationUuid`, `isAnyFeatureApplied`, `msSinceGrowthBookNetworkFetch`, `onGrowthBookFetchSucceeded`, `refreshFeaturesForAccount`, `watchGrowthBookNetworkFetches`; none removed. (4) New early-shell path: `index.pre.js` loads `.vite/build/earlyShell.js` only when the latched pref `mainBundleAfterReadyLatched` (flag `100943337`) is set (or a compile-cache run), and `earlyShell.js` then declines on its own for Wayland (`--ozone-platform=wayland` or `XDG_SESSION_TYPE`/`WAYLAND_DISPLAY`), `--disable-gpu`, hardware acceleration off, an unpackaged app, any extra `process.argv` entry, or `CLAUDE_DESKTOP_BACKGROUND_LAUNCH` (`function Ce(e){if(!p.app.isPackaged||process.argv.length>1||process.env.CLAUDE_DESKTOP_BACKGROUND_LAUNCH!==void 0)return"special_launch";...return ve()||p.app.commandLine.hasSwitch("disable-gpu")||t.isHardwareAccelerationDisabled===!0?"display":...`, as of v6.28899.2).

**Registry / merger keys:** static registry 157 -> 172 top-level keys (+15, -0; top-level split, which counts one more than the method used for v5.11492.5): `androidEmulatorErase` (`gbi()`, Android emulator rollout flag), `artifactApps` (`cbi()` = `!1` -> unavailable in stock Linux `.deb`; enabled across tiers 1/2/3 `2701212339`/`3983690295`/`3574866070` on Linux by `fix_artifact_apps_linux.nim` + `fix_artifact_apps_pre_linux.nim` with `js/artifact_app_window_preload.js`), `bootPlaceholderBottom` (`yz`), `ccdMcpReconnectConnected` (`yz`), `ccdStartsOnIntent` (static unavailable; merger `wz("ccdStartsOnIntent",Gfi)`, flag `1282252907`), `closeShortcuts` (`yz`), `coworkConnectorToken` (static unavailable; merger `Dz(Xri)`, flag `1453788458`), `coworkDeclaredUrls` (`yz`), `customShortcuts` (`LXr()?yz:unavailable`, LXr = the latched pref `customShortcutsLatched` from flag `513457005`, 1p only), `gentleQuince` (`Mui()` = `!1` -> unavailable), `movedMenuKeys` (`wz("movedMenuKeys",yai)`, `yai=()=>!1` -> unavailable), `setModelCodeMarker` (`yz`), `shortcutPlaces` (`yz`), `slateWren` (static unavailable; merger `sbi(e?.webContents)`, password-manager fill / card watch), `sshFolderEntries` (static unavailable; merger `Cmi`, flags `2715281412` / `2297622441`). The async merger grows 41 -> 46 override keys (+`artifactApps`, `ccdStartsOnIntent`, `coworkConnectorToken`, `slateWren`, `sshFolderEntries`). **None of the new keys is gated to darwin/win32 or wrapped in the production gate** (`Kvi` still wraps only `quietPenguin` and `wakeScheduler`); `customShortcuts` is upstream's menu-accelerator rebinding (keys such as `close`, `toggle_terminal_pane`), not the voice-action shortcuts of our Custom Shortcuts feature.

**`enable_local_agent_mode.nim` coverage re-checked:** its seven forced keys are all still in the registry and the features Zod schema with the same gates: `quietPenguin:Kvi(Kyi)` (Kyi darwin/win32 only), `louderPenguin` = merger slot `Yyi()` (`process.platform!=="darwin"&&process.platform!=="win32"||(await ov(),!Y("4116586025"))?{status:"unavailable"}:...`), `chillingSlothFeat:tyi()` and `chillingSlothLocal:iyi()` (both `{status:"supported"}`), `ccdPlugins:yz`, `computerUse:Xyi()` (flag `3676943315`, Wayland portal probe), `computerUseRollout:Zyi("computerUseRollout")`. The claude.ai SPA (ion-dist `shared-4-*.js`) still decides from `computerUseRollout` (`function bT(e,t){return t==="supported"||t==="unavailable"&&e}`) and requires `computerUse` for "capable", so both overrides stay load-bearing. `quietPenguinEnabled:!1,louderPenguinEnabled:!1` still occurs once, and the `louderPenguinEnabled` one-shot kill-switch (`iwt`) is unchanged.

**Sweep method** as for v5.11492.5 (every quoted 6-10 digit literal over `index.pre.js` + `index.js` + all chunks; the other `.vite/build` files, including the new `earlyShell.js`, `launcher.js` and `sideWindow.js`, hold no ID outside that set; each new literal read at its site; plus the unquoted `[,{(]\d{6,10}:` keys). v6.28899.2 has **1150** store-consulted IDs (1178 quoted literals - 28: the 16 known non-template literals - 12 constants such as `100644` / `0123456789` / `1234567890`, the dead gate `312571861`, the force-set `2358734848`, the 3p-only `176975049` - plus 11 new 3p `fetchedAs` remote names and the env value `"1800000"`): **+290, -19** against v5.11492.5. Template `js/growthbook_overrides.js` 879 -> 1150 (`CATALOG_EXPECTED` 1150), new entries tagged `(new in v6.28899.2)`; `docs/claude-desktop-extra.jsonc` regenerated. Unquoted key-only IDs (3p rule tables, not store reads) 113 -> 142. No patch rewrites a catalog ID (`patches/*/*.nim` mention `2486083521`, `3371831021`, `4293378213` in comments only).

**Added (290), grouped:** Computer Use (`chicago` / `app-cu`, ~45): the exported getters `getChicagoLinuxTypeJudgesEveryGraphemeEnabled` (`4239734037`, Linux), `getChicagoGlobalHotkeyRefusalEnabled` (`3520990777`), `getChicagoAbandonedCallStopsEnabled` (`564218991`), `getChicagoFailedWindowReadPassEnabled` (`179167784`), `getSaveSheetRulesEased` (`1556394880`), `getChicagoSaveGateLinkedProtectedFoldersEnabled` (`3962497393`), `getChicagoStandaloneSavePanelCheckEnabled` (`939416315`), `getLeftOnReadEnabled` (`1175059908`), `getCardsAgainstRepetitionEnabled` (`3875258327`), `getHoldRemoteDesktopsEnabled` (`3229711823`), `getWindowRestoreOffMainThreadEnabled` (`1472082769`), `getAppNamesWithoutOsPermissionsEnabled` (`1060479464`), `getSettleMode` (`2859258022`), `getSettingsPaneGrantEnabled` (`16541528`), `getFrontAndCenterEnabled` (`2687254095`), `getNativeWindowsCaptureEnabled` / `...TrialEnabled` (`437704055` / `335686951`), `getHideToastsEnabled` (`1283430601`), `getFullResolutionZoomEnabled` (`725257384`), `getSleepingBeautyEnabled` (`3679362412`), pane alt tool (`4048248744`, `1752003345`, `1773754001`), cloud CU grant TTL (`2722477257` + `3897341106`), and a block of Windows-only checks (`83580953`, `277095913`, `862398835`, `1473872357`, `1745438002`, `2060327138`, `2592127667`, `4278525307`, `247924829`, `2955119487`); a dozen new latched prefs applied through `sN(id,pref)` (`100943337` `mainBundleAfterReadyLatched`, `170868267`, `245624792` `ipcSenderCheckDisabledLatched`, `954211930`, `1270059966`, `2106881549`, `2309663550`, `2462521411`, `2480696238`, `2673162360`, `3318952594`, `3401178455`, `4012159773`) plus `2694715967` `blockFocusWithoutPressLatched` (Chromium feature latch) and the intake/crashpad latches `198626210` / `726456422` / `926832254`; SSH remote and SSH host MCP apps (~20: `1179062242`, `1244413605`, `1952396653`, `2504731266`, `3539660619` staged-checkout kill switch, `3994201640`, `1192160640` / `1027681107`, ...); Code sessions / CCD transcript, MCP and git (~60); remote file downloads (`4219913589`, `2812812313`, `1463346175`, `158372128`, `1659942112`, `2789020031`, `3045740597`); preview / simulator / Android emulator (~20, mostly macOS-oriented); hang watchdog / renderer health (`1966533482`, `3813226298`, `1929717992`, `1402357996`, `2519504084`, `1989017393`); Cowork VM (`1856357070` auto-reinstall off, `2724451310` warm partial resume off, `3293298292` host OOM check off, `1110640936` idle stop, `1579862436` boot/claim waits, `72603030` spawn option); plus OAuth / provider routing, plugins / marketplaces, find-in-page, menus and telemetry gates (see the template notes; about 15 are marked purpose unclear).

**Linux relevance:** `4239734037` is a new Linux-specific Computer Use kill-switch in upstream's own CU layer: `var hKr="4239734037";function gKr(){try{return!(MP()&&_v(hKr)==="off")}catch{return M.warn("[chicago] Linux typing flag unreadable, keeping the file-dialog check on every typed character"),!0}}` (exported as `getChicagoLinuxTypeJudgesEveryGraphemeEnabled`), i.e. upstream now judges every typed grapheme against the file-dialog check on Linux. `2694715967` latches the Chromium feature `BlockingFocusWithoutUserActivation` on every platform (`{gate:"2694715967",preference:"blockFocusWithoutPressLatched",applies:()=>!0,whenSavedOn:["BlockingFocusWithoutUserActivation"],onceSaved:[]}`), which can change programmatic window focus. `100943337` (`mainBundleAfterReadyLatched`) engages the early shell, which is skipped on Wayland and whenever the launcher passes any argument. `275409867` (stealth relaunch maximize restore) and `946906869` (Quick Entry reopen) touch window paths. The Windows-only Computer Use checks are inert on Linux. None of these was acted on.

**Removed (19):** `1089656113` (native crash upload latch), `1126577245` (sync/pull config value), `1232728302` (confined base fast-forward skip), `2142088382` (iOS simulator sub-gate), `2240013170` (title check after a turn), `2255491096` (main view no-flush bytecode latch), `2766542666` / `3042392253` (base-branch sync for autofix / `ccdBaseBranchSync` tool), `2810611640` (Cowork VM stdin in 1 MiB pieces - now unconditional, `writeStdinInPieces` is always used), `3059213726` / `3585327779` (session title suggestions / title from PR), `3315416454` (refuseOnAutostash), `371539023` / `922442190` / `583857784` (session transport attestation / SDK adapter route), `4160352601` (Cowork VM heartbeat monitoring: the heartbeat restart after `[postConnect]` is gone, the new idle-stop timer sits behind a stub `TRa(){return!1}`), `4218923507` (WSL distro list), `4237076858` (spare session prewarm), `975112542` (Cowork memory remote sync). None appears anywhere in v6.28899.2, quoted or as an unquoted key.

#### New Flags in v5.11492.5

Audited 2026-11-14 against fresh v5.1231.0, v5.11492.0 and v5.11492.5 extracts (v5.11492.0 and v5.11492.2 were auto-released without a feature-flag audit; the v5.1231.0 concat reproduces the 854-entry template). v5.11492.5 is a re-minify (582 -> 604 `index.chunk-*` files; Electron 45.2.1 unchanged; agent SDK 0.3.325 single copy). Names as of v5.11492.5: registry `cG()` (was `BG()`; chunk `index.chunk-DOKiptke.js`, which also holds the merger and the features Zod schema; anchor `return{...cG(),...ye}}`), merger `rEi(e)` (was `qvi(e)`), production gate `ZW(e)` (was `Zgi(e)`, same shape `u.app.isPackaged?{status:"unavailable"}:e()`, wraps `quietPenguin:ZW(eTi)`), supported const `$W` (was `IG`), readers `isFeatureEnabled` `X` (dotted `.ldt`), `isFeatureEnabledWithDefault` `qb` (`.udt`), `getFeatureValue` `Hb` (`.adt`), `getParsedFeatureValueForKey` `nx`, `onFeatureChange` `Vb`, `observeFeatureGate` `Bb`, `readBooleanFeature` `Jb` (`.ydt`), `peekBooleanFeature` `Yb`; features-store setter `A_t(e,t){Ib=t;let n=kb;kb=P_t(e);...}` (store `kb`, tag `Ib`, transform `P_t`; 3p rule tables `S_t` + `C_t`, 270 entries).

**Registry / merger keys:** static registry 154 -> 156 top-level keys (+2, -0, both landed in v5.11492.0): `trustedFolders` (`fG("trustedFolders",(()=>gF()?.length!==0))?$W:{status:"unavailable"}`, supported when trusted workspace folders are configured) and `unsendBehindATurn` (`fG("unsendBehindATurn",(()=>!kbi()))?$W:{status:"unavailable"}`, gated by negated `1320925366`). The async merger keeps the same 41 override keys (`return{...cG(),...ye}}`). Neither new key is platform-gated.

**`enable_local_agent_mode.nim` coverage re-checked:** its seven forced keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`, `computerUseRollout`) are all still present in the registry and in the features Zod schema in `index.chunk-DOKiptke.js`; the merger anchor matches once and its callee body lists `quietPenguin:`; `quietPenguinEnabled:!1,louderPenguinEnabled:!1` still occurs once.

**Sweep method** as for v5.1231.0 (every quoted 6-10 digit literal; the 15 non-flag constants dropped; each new literal read at its site, plus unquoted `[,{(]\d{6,10}:` keys). v5.11492.5 has **879** store-consulted IDs (894 quoted literals - 15 non-flag): **+26, -1** against v5.1231.0 (+12 / -1 in v5.11492.0, +14 / -0 in v5.11492.5; 4 additional IDs `176975049`, `3188813033`, `3320991044`, `4228045702` appear only in the 3p rule table and are not store-consulted). Template `js/growthbook_overrides.js` 854 -> 879 (`CATALOG_EXPECTED` 879), new entries tagged `(new in v5.11492.5)`; `docs/claude-desktop-extra.jsonc` regenerated.

**Added (26), grouped:** Setup config-template export window (`141463991`, `2475659828`, `1866637261`, `2005314085` in `.vite/build/configTemplateWindow.js` + `index.chunk-DOKiptke.js`); connector-downloads path expansion & staging (`494998650`, `1185310644`, `2405337647` value flag `maxFiles` default 500, `4032487996`); Computer Use (`1908646081` docked-window exclusion on win32, `3177907274` prompt-cache edit check, `3520650295` value flag `additional` denied-apps list); SSH remote (`1063949593` `findInFiles` ssh-exec kill-switch, `1986389904` host fingerprints, `4137635339` reconnect reuse); terminal-tab tool-module kill-switches (`135178875`, `150485567`, `3141271205`, `3238747831`); Code / Cowork / unsend / OAuth (`401484656` non-ASCII skill directory upload, `785918164` CLI auto-mode classifier model pass-through, `1266278687` `CLAUDE_CODE_USE_MANTLE` env gate, `1320925366` `unsendBehindATurn` kill-switch, `1749872296` OAuth callback flow, `1787961333` worktree prune kill-switch, `2229265257` Bedrock `aws login` profile readiness, `2419104588` custom OAuth redirect URI validation). None is gated to darwin/win32 in a way that blocks Linux (`1908646081` is inside a Windows-only docked-window helper).

**Removed (1):** `4185841952` (value flag `{enabled, model, maxTokens, prompt}` for the work-session group summary config, retired upstream in v5.11492.0).

#### New Flags in v5.1231.0

Audited 2026-11-11 against fresh v4.23118.1 and v5.1231.0 extracts (the old concat reproduces the 791 quoted literals - 14 non-flag = 777 of the v4.23118.x template). v5.1231.0 is a major-number bump with a big re-minify (510 -> 582 `index.chunk-*` files; agent SDK 0.3.321 single copy; the Claude Code version was not re-read). Names as of v5.1231.0: registry `BG()` (was `jG()`; chunk `index.chunk-4DJuDgNS.js`, which also holds the merger and the features Zod schema; anchor `return{...BG(),...ye}}`), merger `qvi(e)` (was `Xsi(e)`), production gate `Zgi(e)` (was `bG(e)`, same shape `u.app.isPackaged?{status:"unavailable"}:e()`, wraps `quietPenguin:Zgi(X_i)`), supported const `IG` (was `P_`), readers `isFeatureEnabled` `X`, `isFeatureEnabledWithDefault` `Gb`, `getFeatureValue` `Hb`, `onFeatureChange` `Rb`, `readBooleanFeature` `Kb`; the platform helper for `louderPenguin` is `$_i()` (darwin/win32 + flag `4116586025`, unchanged shape).

**Registry / merger keys:** static registry 147 -> 154 top-level keys by the same split method (+7, -0): `androidEmulatorDelete` (supported only with the Android emulator rollout flag or `CLAUDE_E2E_ANDROID_EMULATOR`), `lowDataDownloadPause` (`VG("lowDataDownloadPause",tgi)` with `tgi()` returning `!1`, so unavailable), `partnerApprovalCall` (static unavailable; the merger adds it, fed by the managed-policy probe), `remoteFileDownload` (always supported, `setting` all/none/limited), `snugglyPeach` (gated by `100073265`), `unsendKeepsOtherWork` (`4119669316`) and `unsendNamesMessage` (negated `2738209579`). The async merger gains one key, `partnerApprovalCall` (40 -> 41 override keys by the same count). `computerUse` / `computerUseRollout` registry entries and the `louderPenguin` merger source keep their shape. None of the new keys is platform-gated to darwin/win32.

**`enable_local_agent_mode.nim` coverage re-checked (it lives in `patches/linux/`):** its seven forced keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`, `computerUseRollout`) are all still present in the registry (`quietPenguin` behind `Zgi(X_i)`, `ccdPlugins:IG`, `chillingSlothFeat:a_i()` = `{status:"supported"}`) and in the features Zod schema in the same chunk; the merger anchor matches exactly once and its callee body lists `quietPenguin:`; `quietPenguinEnabled:!1,louderPenguinEnabled:!1` still occurs once. The patch holds no flag IDs; the three IDs it mentions (`4116586025`, `3676943315`, `2486083521`) are all still read.

**Sweep method** as for v4.23118.0 (every quoted 6-10 digit literal; the 14 non-flag constants dropped; every new literal read at its site, plus the unquoted `[,{(]\d{6,10}:` keys). v5.1231.0 has **854** store-consulted IDs (869 quoted literals - 15 non-flag: the 14 known plus `1234567890`, the digit row of the keyboard-shortcut table): **+79, -2** against v4.23118.1. Template `js/growthbook_overrides.js` 777 -> 854 (`CATALOG_EXPECTED` 854), new entries tagged `(new in v5.1231.0)`; `docs/claude-desktop-extra.jsonc` regenerated. No patch rewrites a catalog ID (the three in `fix_computer_use_linux.nim` appear only in comments), so nothing was dropped for that reason.

**Added (79), grouped:** terminal-tab tool module kill-switch hooks (`23715543`, `391433927`, `2175379831`, `4181738085`; siblings of `1823572733` / `2594116773`); hang watchdog (`1219357452` kill cap, `1412133650` skip dump, `944513099` value grace ms); git private-index kill-switches (`268419254`, `2232167577`, `536494290`); web-store browser extensions (`373905672` + `2479854325` pane, `3950909221` telemetry, `1384770686` proxied / `1927109882` direct download path); SSH remote (`1372329306` connect fast path, `1778890875`, `2076694557`, `2198545863`, `2285131036`, `2108691361`, `138295846` org policy load step); Computer Use (`1364332585` `reason_kind` on `request_full_control`, `1916550538` glow default, `284836866` preview capture mode, `607957375` mac Airflow save gate); Code / Cowork policy and UI (`3868827574` NativeMessagingHosts write deny, `2984230986` protected-path writes, `4160395690` MCP task hours, `3137950873` Office protocol links, `1096961350`, `1595733846`, `3963906873` plugin bridge MCP allowlist, `3441703248` connector sign-in, `4258941284`); updater (`1460276729` Low Data hold, inert stub); simulator / emulator previews (`2142088382`, `2948282628`, macOS-oriented); the rest are renderer / latch / telemetry gates (see the template notes; a few are marked purpose unclear, e.g. `150855369`, `976110785`, `2059997797`, `1814990514`).

**Linux relevance:** nothing new is gated to darwin/win32 only that Linux would need; `1364332585`, `1916550538`, `284836866` touch Computer Use (reason telemetry argument, glow, preview capture) and `3868827574` is the Chrome native-messaging directory deny for Code sessions (it names the Linux `google-chrome/NativeMessagingHosts` path); none was acted on.

**Removed (2):** `1748356779` (value flag `{system_prompt, user_prompt_template, ...}` for a file-summary helper; the haiku summary helper no longer reads it) and `2124129656` (first-run `baseline_flag` probe of the emptied-folder move record). Neither appears anywhere in v5.1231.0, quoted or as an unquoted key.

#### v4.23118.1 (no flag delta)

Audited 2026-11-10 against a GPG/SHA256-verified pristine v4.23118.0 .deb. v4.23118.1 is a re-minify (509 -> 510 `index.chunk-*` files, main chunk `index.chunk-k6x_9PBk.js`; Claude Code 2.1.321, agent SDK 0.3.321 single copy). Names as of v4.23118.1: registry `jG()`, merger `Xsi(e)`, production gate `bG(e)`, supported const `P_` and reader `gx` keep their v4.23118.0 names; the registry key set is unchanged. Sweep (same method, same 14 non-flag constants): 791 quoted literals - 14 = **777** store-consulted IDs, **+0, -0**; the 287 key-only IDs (`[,{(]\d{6,10}:`) are the same set. Template `js/growthbook_overrides.js` stays at 777 (`CATALOG_EXPECTED` 777). **Corrected:** `1358805273` is the startup PATH-narrowing kill switch (`function rho(){Cx((()=>{gx("1358805273")==="off"?L_t():I_t()}))}`, as of v4.23118.1; see [Startup PATH narrowing](#startup-path-narrowing-new-in-v4231180-names-as-of-v4231181)), not the main-window show/showInactive wrapper: that wrapper (`nho(e)`, as of v4.23118.1) is installed unconditionally and no flag ID gates it.

#### New Flags in v4.23118.0

Audited against a fresh v4.16336.0 extract (it reproduces the 744-entry template). v4.23118.0 is a re-minify (523 -> 509 `index.chunk-*` files; Claude Code 2.1.317, agent SDK 0.3.317 single copy). Names for the record: registry `jG()` (chunk `index.chunk-BKTPbgey.js`, anchor `return{...jG(),...ye}}`), merger `Xsi(e)`, supported const `P_`, production gate `bG(e)` (same shape `u.app.isPackaged?{status:"unavailable"}:e()`, wraps `quietPenguin:bG(...)`), readers `isFeatureEnabled` `X`, `getFeatureValue` `fx`, `onFeatureChange` `ox`, `readBooleanFeature` `gx`.

**Registry / schema keys:** three new capability keys, all static `{status:"unavailable"}` on every platform (no flag behind them): `quietOrchard`, `simulatorSessionScope`, `simulatorScreenshotFlight` (the two simulator keys sit beside `simulatorMiniView`, iOS Simulator is macOS-only). `mcpFinishInApp`, `sableOtter` and `telescopeBridge` are unchanged.

**Sweep method** as for v4.16336.0 (every quoted 6-10 digit literal; the same 14 non-flag constants dropped; each of the 39 new literals read at its site). v4.23118.0 has **777** store-consulted IDs (791 quoted literals - 14 non-flag): **+39, -6** against v4.16336.0. Template `js/growthbook_overrides.js` 744 -> 777 (`CATALOG_EXPECTED` 777), new entries tagged `(new in v4.23118.0)`. No new ID is force-rewritten by a patch; no patch references an added or removed ID.

**Added (39), grouped:** six more terminal-tab tool-module kill-switch hooks (`1288304011`, `490541315`, `3515558089`, `950805256`, `249141774`, `344007114`, siblings of `1823572733` / `2594116773` / `54104814`; only an Anthropic server OFF rule applies); Code/Cowork/SSH policy gates (`1514286730` git branch guard, `1794074103` allowedWorkspaceFolders call-folder kill-switch, `1809310457` plugin-hooks policy kill-switch, `2677132856` Word/PowerPoint preview hold-back kill-switch, `2738289031` HTML preview scripts-off, `3658373024` Console org lock, `36454088` managed-settings enabledPlugins, `636638857` / `828700508` org policy backend, `2333944201` / `443378764` SSH redial / lean-reconnect); OAuth (`1795464860`, `2897856644`); custom plugins marketplace gates (`1387681425`, `3985448564`); Computer Use sub-gates next to `teachModeEnabled` / `batchOnly` (`2198156752`, `3981275407`; mac-oriented, no Linux effect found); simulator (`705531665`); the rest are renderer / telemetry / latch gates. None is Linux-gated.

**Removed (6):** `733405693` (folder-access classifier tier), `1447478638` / `4202409342` / `4200321681` (cowork auto-mode permission gates: `gateEnabled:t.Nnt("...")` sites are gone; the shared helpers `isDestructiveConnectorTool` / `mdmAutoModeDisabled` remain, so the behavior is now unconditional), `3046457088` (scheduled-task permission-resolve routing) and `1923867086` (terminal scrollback log + `read_terminal` live listener; the `scrollbackLog:{...}` option and its `terminal-scrollback` dir are no longer flag-gated).

#### New Flags in v4.16336.0

Audited against a fresh v4.4212.0 extract (it reproduces the 695-entry template: 709 quoted literals minus the 14 non-flag constants). v4.16336.0 is a re-minify (494 -> 523 `index.chunk-*` files). Names for the record: registry `rq()` (chunk `index.chunk-TuGbd4ew.js`, was `tJ()`), supported const `$K` (was `Zq`), merger `n5r(e)` (was `$Gr(e)`), anchor `return{...rq(),...he}}`, production gate `f6r(e)` (was `lWr(e)`, same shape `u.app.isPackaged?{status:"unavailable"}:e()`; wraps `quietPenguin:f6r(d8r)` and `wakeScheduler:f6r(A8r)`), Zod schema `QSt` (was `M_t`, validator `dCt`), change-observer map helper `iq(key,fn)` (was `nJ`).

**Readers** (export map unchanged in shape): `isFeatureEnabled` `X`, `isFeatureEnabledWithDefault` `$b`, `getFeatureValue` `Zb`, `getParsedFeatureValueForKey` `sx`, `onFeatureChange` `qb`, `observeFeatureGate` `Jb`, `peekFeatureGate` `Yb`, `readBooleanFeature` `ex`, `peekBooleanFeature` `tx`, `readEvaluatedFeature` `i3t`, `peekEvaluatedFeature` `a3t`, `peekRuledBooleanFeature` `r3t`, `areFeaturesFromNetworkFetch` `o3t`, `isGrowthBookFreshWithin` `rx`, `onGrowthBookNetworkFetch` `ox`, `isGrowthBookFreshForCurrentAccount` `nx`. Other chunks reach them through the chunk's exports (`t.Nnt` = `X`, `t.Pnt` = `$b`, `t.knt` = `Zb`, `t.jnt` = `sx`, `t.Hnt` = `ex` (`readBooleanFeature`), `t.Dnt` = `o3t`, `t.Rnt` = `qb`, `t.Lnt` = `Jb`, `t.Vnt` = `Yb`, `t.Fnt` = `nx`).

**Registry / schema keys:** registry 138 -> 141 entries, schema 139 -> 142. Added `ccdPreferredBrowser` (`$K`), `cloudSessionMentions` (`iq("cloudSessionMentions",()=>!f0r())?$K:{status:"unavailable"}`, flag `533935115` inside `f0r`), `keptWorktreeDiscardRemote` (`iq("keptWorktreeDiscardRemote",p0r)`, flag `2968403838`), `simulatorAndroidQuitShortcut` (`{status:"unsupported",reason:"Detaching an Android device with \u2318Q requires macOS",unsupportedCode:"unsupported_platform"}`, static, every platform but macOS). Removed `chatTab` (was `...&&AT("chat",eJ).allows("device")?Zq:{status:"unavailable"}`; `desktopHome` replaces it, as the upstream changelog says for `chatTabEnabled`). The merger still has 37 override keys.

**Sweep method** as for v4.4212.0 (every quoted 6-10 digit literal; the same 14 non-flag constants dropped: `000000`, `00000000`, `00000001`, `0123456789`, `040000`, `100644`, `100755`, `1048576`, `120000`, `160000`, `2147483647`, `999999999`, the dead gate `312571861` and `2358734848`, which `js/growthbook_overrides.js` forces; no new non-flag literal, each of the 62 new literals read at its site). v4.16336.0 has **744** store-consulted IDs (758 quoted literals - 14 non-flag): **+62, -13** against v4.4212.0. Template `js/growthbook_overrides.js` 695 -> 744 (`CATALOG_EXPECTED` 744), new entries tagged `(new in v4.16336.0)`. Patch-side IDs unchanged: `2486083521` is a comment and `4293378213` an anchor in `fix_computer_use_linux.nim` (neither force-rewritten), both stay templated.

**Removed (13):** the SSH module gates `98041341` / `1417220597`, the one-function SSH kill-switch modules `1731450842` (login-by-file), `2071783254` (network wait), `3457044425` (kill farewell), `356538592` (daemon dial check), `607406988` (bounded connect budget), `994878011` (sleep redial), the SSH fork managed-mcp.json probe skip `3950286855`, the plugin-manager manifest filters `2783230213` / `2418078319` (`keepsRefusedManifestsOut` / `keepsLspDroppingManifestsOut` are gone), the shadow-git `3881910538` (replaced by `3817587187`, same `realObjectsDir` use) and **`3052534774` (main window title follows the page title)**: the main window's OS title is now static (a helper preventDefaults `page-title-updated`); see `fix_profile_window_title.nim`.

**Linux-relevant new flags (each read at its call site):**

| ID | Reader | What it gates | Patched? |
|----|--------|---------------|----------|
| `1007746512` | `t.Hnt(a)==="off"` (buddy.js chunk) | Hardware Buddy BLE pairing: `setBluetoothPairingHandler` now refuses every pairing kind except passkey entry (`Bluetooth pairing refused: only passkey-entry pairing is accepted`); only a server OFF rule restores the old `n({confirmed:e.pairingKind==="confirm"})` Just Works path. Electron calls this handler on Windows and Linux only, so this is a Linux behavior change | No |
| `2810611640` | `X(Xxi)` | Cowork VM process: stdin is written in 1 MiB pieces (`writeStdinInPieces`, surrogate-safe split) through the VM client; platform-neutral, applies to the Linux VM backend | No |
| `1157970205` | `X` (`FSr`) | Main window `before-input-event`: Ctrl+K (`r.control`, not `r.meta`, so Ctrl on Linux) opens the command palette (`dispatchOpenCommandPalette`) | No |
| `1898752217` | `X` (`i3n`) | Main window navigation state gains `listsPages` (Back/Forward page lists) | No |
| `140236651` | `X` | Context menu Copy Image: ON falls back to `webContents.copyImageAt` | No |
| `498527479` | `sx(id,"macosMajors",[])` | Computer Use macOS-major list (`ZG()` = darwin); inert on Linux | No |
| `1373298314` / `4218923507` | `t.Nnt` | Windows installer pre-check / `alwaysAskWslExe`; inert on Linux | No |

Nothing else in the 62 gates Computer Use, Quick Entry or the window frame. The Computer Use gate `QG()` (`process.platform==="linux"&&!X("3676943315")`, `win32` + `40173473`) is byte-for-byte the v4.4212.0 `ZK()` under new names. `louderPenguinEnabled`'s one-shot reset moved into `m2t(e)` (`Cb.louderPenguinEnabled===void 0&&e.louderPenguinEnabled===!0&&(Sb("louderPenguinEnabled",!1),Cb={louderPenguinEnabled:!1})`), same behavior; the defaults literal `quietPenguinEnabled:!1,louderPenguinEnabled:!1` still occurs once.

#### New Flags in v4.4212.0

Audited against the v4.29.0 extract (the previous audit; its sweep reproduces the 672-entry template: 686 quoted literals minus 14 non-flag constants). v4.4212.0 is a re-minify (483 -> 494 `index.chunk-*` files). Names for the record: registry `tJ()` (chunk `index.chunk-CvhJZ02X.js`, was `YK()`), supported const `Zq` (was `GK`), merger `$Gr(e)` (was `UUr(e)`), anchor `return{...tJ(),...he}}`, production gate `lWr(e)` (was `$Vr(e)`, same shape `u.app.isPackaged?{status:"unavailable"}:e()`; wraps `quietPenguin:lWr(cGr)` and `wakeScheduler:lWr(DGr)`), Zod schema `M_t` (was `k_t`, validator `W_t`), setter `GXt(e,t)` (store `fx`, tag `px`, transform `BXt`; was `DXt` / `Nb`), async helper `aJ(fn)` / change-observer map `nJ(key,fn)` (were `$K` / `XK`).

**Readers** (export map still 26 names, none added or removed): `isFeatureEnabled` `jx`, `isFeatureEnabledWithDefault` `Mx`, `getFeatureValue` `kx`, `getParsedFeatureValueForKey` `Bx`, `onFeatureChange` `Tx`, `observeFeatureGate` `Ex`, `peekFeatureGate` `Dx`, `readBooleanFeature` `Nx`, `peekBooleanFeature` `Px`, `readEvaluatedFeature` `bZt`, `peekEvaluatedFeature` `xZt`, `peekRuledBooleanFeature` `yZt`, `areFeaturesFromNetworkFetch` `SZt`, `isGrowthBookFreshWithin` `Ix`, `onGrowthBookNetworkFetch` `zx`. Other chunks reach them through the chunk's exports (`t.S7` = `jx`, `t.C7` = `Mx`, `t.v7` = `kx`, `t.b7` = `Bx`, `t.j7` = `Nx` (`readBooleanFeature`), `t.g7` = `SZt`, `t.D7` = `Tx`, `t.E7` = `Ex`, `t.w7` = `isGrowthBookFreshForCurrentAccount`).

**Sweep method** as for v4.29.0 (every quoted 6-10 digit literal; the same 14 non-flag constants dropped: `000000`, `00000000`, `00000001`, `0123456789`, `040000`, `100644`, `100755`, `1048576`, `120000`, `160000`, `2147483647`, `999999999`, the dead gate `312571861` (still `applies:()=>!1`) and `2358734848`, which `js/growthbook_overrides.js` forces; no new non-flag literal). v4.4212.0 has **695** store-consulted IDs (709 quoted literals - 14 non-flag): **+32, -9** against v4.29.0. Template `js/growthbook_overrides.js` 672 -> 695 (`CATALOG_EXPECTED` 695), new entries tagged `(new in v4.4212.0)`. The only patch-side ID, `2486083521`, is a comment in `fix_computer_use_linux.nim` (not force-rewritten) and stays templated.

**One new flag touches Linux, window chrome only:** `1116624256` (default ON, GNOME only). Verbatim: `var wHi=()=>Mx("1550954491",!0),THi=()=>NO()==="gnome"&&Mx("1116624256",!0);` and in the input handler `r.onKey(c)==="open"&&wHi()&&!THi()&&t()`, where the chunk-local `NO()` is `XDG_CURRENT_DESKTOP` classification (`kde`/`gnome`/`other`). Net effect: a bare Alt-key tap no longer opens the application-menu popup (`SHi`) on GNOME; KDE and the rest keep it (`1550954491`). Our `fix_native_frame.nim` sets `autoHideMenuBar` on Linux, which is a separate Electron-level path and is not touched. Nothing else in the 32 gates Computer Use, Cowork VM, Quick Entry or the window frame; the Computer Use gate `fGr()` (platform Set check, account flag `3676943315`, Wayland portal hint `unsupported_session`) and `pGr()` (rollout) are byte-for-byte what v4.29.0 had under other names. Notable new IDs (each read at its call site):

| ID | Reader | What it gates | Patched? |
|----|--------|---------------|----------|
| `1116624256` | `Mx(id,!0)` (`THi`) | GNOME only: a bare Alt tap no longer pops up the main menu (see above) | No |
| `1597905652` | `t.C7(id,!0)` / `Mx` | PATH for the host CLI runner and the file-index search worker keeps only absolute entries (`yIr`: `path.isAbsolute`) | No |
| `1951152674` | `jx` (`W2n`) | File > Browser: ON shows the Use the Browser from Cloud Sessions checkbox (`launchRemoteBrowserAllowed`), sibling of `3424452980` | No |
| `1055025872` | `jx` (`IPi`) | Browser pane live capture: a collapsed (zero width/height) tab view is no longer treated as live background | No |
| `1766199337` | `t.S7` | Client-metrics reporting to `ClientMetricsService/ReportMetrics` (also needs a non-HIPAA org, no `CI` env) | No |
| `4283904245` | `Mx(id,!0)` | OAuth: ON refuses to send `/authorize` when the server says the sign-in is too old, the person signs in again | No |
| `225254187` | `Nx(id)==="off"` | Scheduled-task auto-approve: a permission update that is not a rule (directory grant, mode change) is refused; only a server OFF rule lifts it | No |
| `4222693461` | `t.j7(id)!=="off"` | `launch.json` card in the launch flow (`xf`): only a server OFF rule turns it off | No |
| `930231994` | `t.j7(id)!=="off"` | Spaces API `openFile`: only a server OFF rule opens through `shell.openPath` instead of the in-app cleared-file opener | No |
| `340132524` / `3422746196` | `t.g7()&&t.j7(id)==="off"` | Terminal-tab tool module (`stop_terminal_tab` / `list_terminal_tabs`) kill-switch hooks, siblings of `2768029720` | No |
| `1891043310` / `3787062664` / `3881910538` | `t.C7(id,!0)` | shadow-git runner: content-filter discovery, hardened write config-arg set, `realObjectsDir` pass-through | No |
| `1897171699` | `t.S7` | `git worktree add` / sparse-worktree reuse: ON skips peeling the start point to `<ref>^{commit}` | No |
| `2108051610` | `t.C7(id,!0)` | Remote (SSH) file reads: trim one trailing newline instead of `trim()`, resolve symlink targets with `readlink` | No |
| `2794454688` / `4218288479` / `3838421646` | `t.S7` | SSH: same-computer-check kill-switch (3p `forced` true), log own-masks kill-switch, engine module gate | No |
| `2640709523` / `292731222` | `t.S7` | Worktree tombstone gone-remove drop / harness worktree move-state clear kill-switches | No |
| `2930141747` | `t.C7(id,!0)` | Plugin CLI op classifier `flagAliases` option | No |
| `295262817` | `e.C7(id,!0)` | Path helper: ON strips only trailing `/`, OFF strips `/` and `\\` | No |
| `3151580982` | `jx` (`wz`) | Launch-preview local network access: the allowed-origin grant applies only while the flag is OFF | No |
| `576725847` | `t.v7(id,!0)!==!1` | Second tier of the sensitive-path patterns in connected-folder edits (make/just/mkdocs/sphinx wrappers, `conf.py`, `mkdocs.yml`) | No |
| `78399033` | `jx` | Plugin settings rewrite: ON turns off `rewriteInPlace` for a settings file inside the workspace | No |
| `937808763` | `t.C7(id,!0)` | Session branch outputs copy links the copy into place with a file-descriptor-relative link | No |
| `358931075` | `Mx(id,!0)` (`pVr`, export `Hk`) | Code session folder grants: the worktree `leaves` check (`lo`) for local sessions | No |
| `1954195624` | `t.C7(id,!0)` | git SSH helper module gate (`za()`) | No |

The remaining new IDs are macOS-only simulator pieces (`215135074` iOS simulator unseen-pause, `3824145208` Android emulator inspector, `316218145` simulator history; all behind `Pq()`/`Fq()` platform gates, inert on Linux). Six of the 32 are hoisted into consts (`1891043310`, `3787062664`, `3881910538`, `2108051610`, `930231994`, `576725847`) and only a quoted-literal sweep finds them.

**Removed** (0 occurrences in the bundle, dropped from the template): `160242894` and `2062156710` (SSH connect fast-path and lean-reconnect force-on; `fe(){return de()===!1}` now reads only the `CLAUDE_DESKTOP_SSH_CONNECT_FASTPATH` env), `1672337201` (plugin pack stall-watchdog opt-out), `1825995196` (SSH background-readopt kill-switch; `xS()` is now `x.t()` only), `1959693801` (SSH session MCP-on-host after restart), `1984014873` (`isSkippedBlockRestoreKillswitchOn` module gone), `2576868839` (`isSignalWakeKillswitchOn` module gone), `2620213359` (inverted gate of the dynamic-commands chunk, now unconditional), `480673358` (host worktree write guard kill-switch: `xF(e){return e!=="darwin"||!t.S7("2222745432")}`, so the guard is now always on off macOS, including Linux). All nine are retired gates whose code is now unconditional or removed.

**Static registry `tJ()`** (was `YK()`; supported const `Zq`): 137 -> 138 keys, + `projects` (`yUr()?Zq:{status:"unavailable"}`, `yUr(){return K().workspace?.projectsEnabled!==!1}`, a managed `workspace.projectsEnabled` switch, not a GrowthBook flag). **Async merger `$Gr(e)`** (was `UUr(e)`), anchor `return{...tJ(),...he}}` (1 match): 37 override keys, unchanged set. **Zod schema `M_t`** (was `k_t`; validator `W_t`): 138 -> 139, + `projects`.

**3p rule tables:** 220 -> 244 entries (+24, -0). Rule counts: `remote` 103 (was 97), `always` 55 (42), `forced` 38 (37), `when` 29 (25), `forcedFor` 12, `computed` 5, `follows` 2. Store-consulted IDs newly given a rule: `1055025872`, `225254187`, `3151580982`, `3838421646`, `4218288479`, `78399033` (all `remote`) and `2794454688` (`forced` true). The other 17 added keys (13 `always`, 4 `when selfHostedSessions`) are key-only, not store-consulted, not templated.

**enable_local_agent_mode:** `enable_local_agent_mode.nim` forces no flag ID (it appends keys to the merger's return object), so nothing was renamed away. Read-only check against the v4.4212.0 extract: the merger anchor `return{...tJ(),...he}}` matches once (and `tJ()`'s body lists `quietPenguin:`), the preference-defaults needle `quietPenguinEnabled:!1,louderPenguinEnabled:!1` matches once. All seven override keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`, `computerUseRollout`) are in the Zod schema `M_t`. Gating unchanged: `quietPenguin` `lWr(cGr)` (production gate; `cGr` is darwin/win32 only), `louderPenguin` merger slot `t` (`dGr()`), `chillingSlothFeat` `_Wr()` and `chillingSlothLocal` `bWr()` (both plain `{status:"supported"}`), `ccdPlugins` is `Zq`, `computerUse` `fGr()`, `computerUseRollout` `pGr()`. The cowork VM flags `coworkKappa` `123929380`, `coworkArtifacts` `2940196192`, `coworkAutoModeAlwaysAllowOverride` `4200321681` and `ccdGitEngine`/`sessionPrOwnership` `959099749` are unchanged.

#### New Flags in v4.29.0

Audited against the v3.6556.2 extract (the previous audit; its sweep reproduces the 635-entry template exactly: 648 quoted literals minus 13 non-flag constants). v4.29.0 is a major version bump with a re-minify (462 -> 483 `index.chunk-*` files). Names for the record: registry `YK()` (chunk `index.chunk-Sq9qOqtc.js`, was `Oq()`), supported const `GK` (was `vq`), merger `UUr(e)` (was `WMr(e)`), anchor `return{...YK(),...he}}`, production gate `$Vr(e)` (was `gq()`, same shape `u.app.isPackaged?{status:"unavailable"}:e()`; wraps `quietPenguin:$Vr(QHr)` and `wakeScheduler:$Vr(_Ur)`), Zod schema `k_t` (was `_pt`, validator `V_t`), setter `DXt(e,t)` (store `Nb`, was `PWt` / `fx`), async helper `$K(fn)` / change-observer map `XK(key,fn)`.

**Readers** (export map still 26 names, none added or removed): `isFeatureEnabled` `Qb`, `isFeatureEnabledWithDefault` `$b`, `getFeatureValue` `Xb`, `getParsedFeatureValueForKey` `sx`, `onFeatureChange` `Kb`, `observeFeatureGate` `qb`, `peekFeatureGate` `Jb`, `readBooleanFeature` `ex`, `peekBooleanFeature` `tx`, `readEvaluatedFeature` `nZt`, `peekEvaluatedFeature` `rZt`, `peekRuledBooleanFeature` `tZt`, `areFeaturesFromNetworkFetch` `iZt`, `isGrowthBookFreshWithin` `rx`, `onGrowthBookNetworkFetch` `ox`. Other chunks reach them through the chunk's exports (`t.H3` = `$b`, `t.V3` = `Qb`, `t.L3` = `getParsedFeatureValueForKey`, `t.X3` = `readBooleanFeature`, `t.F3` = `areFeaturesFromNetworkFetch`).

**Sweep method** as for v3.6556.2 (every quoted 6-10 digit literal; the same 13 non-flag constants dropped: `000000`, `00000000`, `00000001`, `0123456789`, `040000`, `100644`, `100755`, `1048576`, `120000`, `160000`, `999999999`, the dead gate `312571861` (still `applies:()=>!1`) and `2358734848`, which `js/growthbook_overrides.js` forces). New non-flag literal: `2147483647` (`z-index` of the Computer Use overlay layer in an embedded script), dropped. v4.29.0 has **672** store-consulted IDs (686 quoted literals - 14 non-flag): **+39, -2** against v3.6556.2. Template `js/growthbook_overrides.js` 635 -> 672 (`CATALOG_EXPECTED` 672), new entries tagged `(new in v4.29.0)`. The two removed IDs are retired gates whose code is now unconditional: `1709366921` (EXDEV copy gate: the cross-device swap now always takes the handle-relative path first, `ljn`) and `3469616823` (skill-creation org-block override: `skill_creation` blocking is now decided without it). A key-only sweep (`[,{(]\d{6,10}:`) adds no store-consulted ID; the 79 key-only IDs are 3p rule-table keys.

**No new flag gates a darwin/win32-only feature that matters on Linux.** The new IDs gate cross-platform surfaces (Browser pane, permissions, Cowork, plugins, shadow-git, app menu). Two are inert helpers with no caller in the bundle (`2956369517` `DBr()`, `3459748034` `ozr()`), and `234780002` (`officeHandoffDeviceSigning`, the Excel add-in handoff proof) only matters when an Office add-in hands a workbook to Desktop. Notable new IDs (each read at its call site):

| ID | Reader | What it gates | Patched? |
|----|--------|---------------|----------|
| `234780002` | `$b(id,!0)` (`yLr`) | NEW feature `officeHandoffDeviceSigning` (registry `{status:"unavailable"}`, merger `$K(()=>XK("officeHandoffDeviceSigning",yLr))`): Excel handoff requests (`[excel-handoff]`, `.xlsx` only) carry a device `proof` checked against the stamped secret (`proof_ok` / `proof_bad` / `proof_missing`) | No |
| `1037176078` | `Qb` (via `Axi("view",id,listener)`) | Browser pane tool-point listener on the `view` surface; sibling of `2885273120` (`renderer` surface, v3.6556.2); `jxi` runs a listener only while its gate is on | No |
| `1820181386` | `Qb` | Browser tab debugger guard: `Target.attachedToTarget` / `detach` handling and `attach` / `sendCommand` refuse a tab whose main frame is an app page (`the app did not attach to this tab`) | No |
| `3353561839` | `Qb`, observed (`qb`) | Browser pane shared-use notice (`sharedUse`: pointer, keyboard, toolbar, earlierPage); a flip re-reads every tab gate | No |
| `113905462` | `Qb` | Browser pane screenshot capture sequencing: ON skips waiting for running captures and returns every capture | No |
| `2356766696` | `t.H3(id,!0)` | Browser consent reader `selectBrowserCardWithoutLiveSelection` | No |
| `95495057` | `ex(id)==="on"` | Browser-extension bridge `isAccountMismatchEnforced`: only an Anthropic server ON rule applies, an override cannot | No |
| `1927384307` | `ex(id)==="off"` | `Skill`, `Workflow`, `ClaudeInChromeDomain` are always-allowed tools in permission rules; only a server OFF rule switches it off | No |
| `216703866` | `ex(id)==="on"` (`Rva`) | Bash/PowerShell stored-approval check: drops approvals that do not belong to the request's rule (no rule of that tool, or 5+ rules); only a server ON rule applies | No |
| `3098422930` | `t.X3(id)==="off"` | Pane tool permission: server OFF makes a pane tool ask regardless of the CLI's reported auto mode | No |
| `3561271051` | `t.H3(id,!0)` | An unattended per-call artifact ask (`artifacts_per_call_ask`) escalates for the person | No |
| `1655142490` | `t.H3(id,!0)` | `web_fetch` approval-card branch for a session in an eligible permission mode, with the per-session URL allowlist | No |
| `3782147869` / `549725139` | `t.V3` | `userSettingsReadHost` gate pair (`kr()`: on unless `3782147869` is on and `549725139` is off); 3p table: `3782147869` forced false, `549725139` remote | No |
| `4061344840` | `t.V3` | Session file outside-folder actions: ON returns `canReveal` only and drops the ask-to-read action | No |
| `2137293109` | `t.H3(id,!0)` | Cowork protected mounts: folder grants for a known mount carry the hide/glob protected-subpath list (`b()` / `ee()`) | No |
| `1182589080` | `$b(id,!0)` | Cowork live-artifact (`cowork_live_artifact`) `safeHtmlWrites`: HTML writes into the artifact folder use the safe writer | No |
| `95201993` | `Qb` | Cowork bypass-permissions check (`YDa`): ON (or 3p) uses the local setting path instead of the managed device setting + org flag | No |
| `2860690664` | `Jb(id)?.value===!0` | Cowork confinement telemetry (`cowork_folder`, `remote_folder`, `sandbox_on`, `launcher_marked`) | No |
| `1130664526` | `t.H3(id,!0)` | MCP connect: a condemned connection's pending handshake deadline replaces the fixed timeout | No |
| `1789959282` | `t.H3(id,!0)` | Plugin CLI command op classification (`mY(C,s,!1,!flag)`) | No |
| `2768556909` | `t.X3(id)==="off"` | Plugin pack stall watchdog (`packStallMs:6e4`): only a server OFF rule disables it | No |
| `285176328` | `ex(id)==="off"` | Desktop extension `userConfig` save: OFF blocks it (`Extension settings not saved`) | No |
| `4192108451` | `t.V3` | Shadow-git sync writes through the `.claude/.cc-writes` staging dir (atomic `writeFileAtomic` when ON, exclusive write when OFF) | No |
| `2950187366` | `t.H3(id,!0)` | Scheduled-task sessions: project-config root fence delivery check | No |
| `3701344212` | `t.V3` | Remote-control auto-enable reconcile after adoption (`rcAutoEnable`) kill-switch | No |
| `1751199319` | `t.V3` | `isOwnEnvRuleKillswitchOn` | No |
| `2526291435` | `Qb` | `[dispatch-local-history]` kill-switch (`eOa()` returns `!flag`) | No |
| `2255491096` | `kFr(id,"mainViewNoFlushBytecodeLatched")` | Main view no-flush bytecode latch: the flag value is written to a latched pref (not 3p) | No |
| `3031066511` | `$b(id,!0)` | Main window `hangKillSpareEnabled` | No |
| `1017541736` | `Qb` | Design window `/logout` navigation is a sign-out only while the flag is OFF | No |
| `1420073448` / `4111642677` / `624882822` | `$b` + app-menu rebuild observer | File > New Project / Ctrl+Tab session switching / Help > View Changelog | No |
| `776434665` | `t.V3` + `t.F3` | Desktop skills and plugins notice when org/account settings have not loaded | No |
| `1966121882` | `t.L3(id,null)` (value) | Cloud scheduling window (start/end minutes) in the Tasks can move to the cloud later text | No |
| `2927833255` | `t.H3(id,!0)` | CLI version-gated capability, sibling of `1835121223` / `2153038254` / `4288313598` | No |

The remaining new IDs (`2956369517`, `3459748034` inert; see the template notes) have no consumer worth a row.

**Static registry `YK()`** (was `Oq()`; supported const `GK`): 136 -> 137 keys, + `officeHandoffDeviceSigning` (`{status:"unavailable"}`, last key). **Async merger `UUr(e)`** (was `WMr(e)`): 36 -> 37 override keys, + `officeHandoffDeviceSigning` (between `mcpFinishInApp` and `trayIcon`). **Zod schema `k_t`** (was `_pt`): 137 -> 138 keys, same addition.

**3p rule tables:** 204 -> 220 entries (+18, -2). Rule counts: `remote` 97 (was 86), `always` 42 (41), `forced` 37 (35), `when` 25 (21), `forcedFor` 12, `computed` 5, `follows` 2 (4). Four new `when selfHostedSessions` rules (`3507198784`, `389591795`, `4272127461`, `989671419`; the condition existed in v3.6556.2 with 12 rules, now 16) and `621810404` `always` are key-only (not store-consulted, not templated). Existing store-consulted IDs newly given a 3p rule: `2026670512`, `2120747855` (forced true), `770138930`. Removed rule keys: `1686253244`, `507049721`.

**enable_local_agent_mode:** `enable_local_agent_mode.nim` forces no flag ID (it appends keys to the merger's return object), so nothing was renamed away. The merger anchor matches once (`YK()`, `quietPenguin:` inside the 4000-char window); the preference-defaults needle matches once; run against a staged stub+chunks concat of the v4.29.0 extract it reports `[PASS] 2/2` (`7 features overridden`). All seven override keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`, `computerUseRollout`) are in the Zod schema `k_t`. Gating unchanged: `quietPenguin` `$Vr(QHr)` (production gate), `louderPenguin` merger slot `t`, `chillingSlothFeat` `sHr()`, `chillingSlothLocal` `uHr()`, `ccdPlugins` is `GK`, `computerUse` `nUr()` (`VG()` platform check, account flag `3676943315`), `computerUseRollout` `rUr()` (`XK("computerUseRollout",_Nr)` plus the rollout-fetched latch). The cowork VM flags `coworkKappa` `123929380`, `coworkArtifacts` `2940196192`, `coworkAutoModeAlwaysAllowOverride` `4200321681` and `ccdGitEngine`/`sessionPrOwnership` `959099749` are unchanged and untouched by the patch.

#### New Flags in v3.6556.2

Audited against the v3.1623.3 extract. v3.1623.3 was auto-released without an audit but carries exactly the v3.1623.0 flag set (its sweep reproduces the 619-entry template, 516 call-shaped), the same registry, merger and schema key sets and the same 3p rule table, so the diff below is against both. v3.1623.3 names, for the record: registry `VG()`, merger `Vjr(e)`, gate `Qkr()`, schema `rut` (validator `hut`), setter `$Bt` (store `ib`, tag `ab`, transform `JBt`), readers `Cb` (`isFeatureEnabled`) / `wb` (`isFeatureEnabledWithDefault`) / `xb` (`getFeatureValue`), chunk `index.chunk-DzV1Jbrw.js`. One chunk still holds the registry, merger, Zod schema, 3p rule tables, GrowthBook store and reader exports: `index.chunk-Dq5Ox9te.js` (462 `index.chunk-*` files, was 389). One embedded agent SDK copy (`CLAUDE_AGENT_SDK_VERSION="0.3.308"`).

**Readers** (export map still 26 names): `isFeatureEnabled` `Px`, `isFeatureEnabledWithDefault` `Fx`, `getFeatureValue` `Mx`, `getParsedFeatureValueForKey` `Ux`, `onFeatureChange` `Ox`, `observeFeatureGate` `kx`, `peekFeatureGate` `Ax`, `readBooleanFeature` `Ix`, `peekBooleanFeature` `Lx`, `readEvaluatedFeature` `lGt`, `peekEvaluatedFeature` `uGt`, `peekRuledBooleanFeature` `cGt`, `areFeaturesFromNetworkFetch` `dGt`, `isGrowthBookFreshWithin` `zx`, `onGrowthBookNetworkFetch` `Hx`. Other chunks reach them through the chunk's exports (`t.u0` = `Px`, `t.d0` = `Fx`, `t.y0` = `Ix`, `t.p0` = `zx`). Features-store setter `PWt(e,t){px=t;let n=fx;fx=kWt(e);...}` (store `fx`, tag `px`, transform `kWt`). `Lx` still returns `"off"` only for a `false` entry whose source is on the allow-list, so a `cdb-override` `false` reads `"absent"` through `Ix` / `Lx` (relevant for the new `1934689456`).

**Sweep method** as for v3.1623.0 (every quoted 6-10 digit literal, minus the non-flag constants `000000`, `00000000`, `00000001`, `0123456789`, `040000`, `100644`, `100755`, `120000`, `160000`, `999999999`, the dead gate `312571861` (`applies:()=>!1`, HTTP cache zstd latch) and `2358734848`, which `js/growthbook_overrides.js` forces). New non-flag literal: `1048576` (`"hw.gltransport.asg.writeBufferSize":"1048576"` in the Android emulator AVD config), dropped. `5000000` is gone. The only patch-side ID, `2486083521`, is a comment in `fix_computer_use_linux.nim` (not force-rewritten) and stays templated. v3.6556.2 has **635** store-consulted IDs (526 call-shaped, 109 only through a const): **+17, -1** against v3.1623.3. Template `js/growthbook_overrides.js` 619 -> 635 (`CATALOG_EXPECTED` 635), new entries tagged `(new in v3.6556.2)`. The unquoted 3p-table keys add no ID the sweep misses (the 77 key-only IDs are the same set as in v3.1623.3).

| ID | Reader | What it gates | Patched? |
|----|--------|---------------|----------|
| `1143436119` | `Fx(id,!0)` | Plugin CLI commands use the install record's plugin name (warns once when `plugin.json`'s `name` differs: "CLI permissions use the install record's name"); a plugin whose name fails validation is skipped | No |
| `1215234211` | `t.u0` (`Px`) | `aX(e)`: the SSH policy-retirement sweep runs on every session-monitor tick, not only while GrowthBook data is more than 2h old (`!isGrowthBookFreshWithin(72e5)` or last network fetch over 2h ago). New 3p rule `1215234211:{rule:"forced",value:!0}` | No |
| `1934689456` | `t.y0` (`Ix`, `==="off"`) | `bootstrapVerifyDisabled()` in `GitWorktreeManager`: off skips `verifyBootstrapFiles` for a reused worktree. Only an Anthropic `force`/`experiment` false switches it off; an override cannot | No |
| `1936069307` | `Fx(id,!0)` (`kOr`, export `GT`) | Code session warm/start re-checks a Desktop-made (non-hook) git worktree at the session folder before spawning (`mE(cwd)`) | No |
| `2369932081` | `Px` | `device_link` tool on the remote tools device: returns this computer's registered device key for a `cse_` session; off answers `{refusal:"feature_off"}` | No |
| `2684344147` | `Px`, observed (`kx`) | MCP apps from SSH hosts: `$Dr()` = `513873720` (`epitaxyMcpAppPane`, env `CLAUDE_E2E_COPPER_HARBOR`) AND this flag (env `CLAUDE_E2E_SSH_HOST_MCP_APPS`) | No |
| `2885273120` | `Px` per call (`j4i("renderer",id,...)`) | Browser pane tool-point listener: forwards where an agent's browser tool acts to the renderer (`dispatchPreviewToolPoint`) | No |
| `2978765495` | `getFeatureValue(id,!0)` | Desktop extensions runtime info: live Node/Python version discovery (`supportedLatestMcpbManifestVersion:"0.4"`); off uses the cached legacy probe | No |
| `305263438` | `Px`, observed (`kx`) | Browser tools `handoff` parameter on `tabs_select` (asks the app to show this chat's Browser pane to the user); a flip reloads the remote tools device (`browser_pane_reconcile`) | No |
| `3091959505` | `t.u0` (`Px`) | A project-thread remote session keeps its requested permission mode only with this flag and a trusted device (`claude_code_trusted_devices_required`) | No |
| `3141359837` | `Px` | Installed-update enforcement default when auto-update is disabled by policy and `installedUpdateEnforcement.enabled` is unset (`gate_source:"flag"`); pairs with the new deployment keys `installedUpdateEnforcementEnabled` / `installedUpdateEnforcementHours` | No |
| `3373978046` | `t.u0` (`Px`) | `isWslWorkspaceFoldersEnabled`: WSL workspace folders. Windows-only, inert on Linux | No |
| `3424452980` | `Px` | `isContainerLocalhostEnabled`: the Browser pane offers the `cloud` preview tool list instead of `cowork` and skips the host-origin check | No |
| `451826559` | `t.u0` (`Px`) | Connector file-reference fill kill switch (Drive host fill for remote MCP calls, `lam_drive_host_fill`); also on while flags are older than 3h (`Tw=108e5`) | No |
| `537165055` | `t.u0` (`Px`) | `readFileContents` kill switch: on resolves a file's folder as its parent directory instead of the nearest allowed folder | No |
| `592261068` | `Px` | `cardFolderPickerOn`: folder picker on the Code session card (sits with the rc-serve quartet `1183214304` / `3764441751` / `1410651677` / `30891128`) | No |
| `632367876` | `t.u0` (`Px`) | Transcript report reads on the session host (`transcript-report`); off returns `Disabled` | No |

**Removed** (0 occurrences in the bundle, dropped from the template): `2841250005` (plugin sync force-install of missing plugins; v3.1623.3 `$(){return t.d1("2841250005")}` next to `4039294468` / `3963759544` / `982691970`).

Existing template note corrected: `513873720` is the `epitaxyMcpAppPane` gate (`Mq("epitaxyMcpAppPane",QDr)`, `QDr=()=>ta("CLAUDE_E2E_COPPER_HARBOR")||Px("513873720")`), not a side-sessions sub-gate.

**Static registry `Oq()`** (was `VG()` in v3.1623.3, `dW()` in v3.1623.0; supported const `vq`, production gate `gq()`): 135 -> 136 keys, + `androidEmulatorCreate:yMr()` (same function as `androidEmulator`: `YK()` rollout check, else `unsupported` "Android emulator is disabled by its rollout flag"). `computerUse` is `cMr()` (`Mq("computerUse",()=>Px("3676943315"))`), `computerUseRollout` `lMr()`, `sideSessions` `arr()?vq:{status:"unavailable"}`. A second, unrelated `Oq` lives in `index.chunk-M-nBbhoO.js`. **Async merger `WMr(e)`** (was `Vjr(e)`), anchor `return{...Oq(),...me}}` (1 match): 36 override keys, unchanged set. **Zod schema `_pt`** (was `rut`; validator `kpt(e)`): 136 -> 137, + `androidEmulatorCreate`; every registry key is in the schema, `louderPenguin` is schema plus merger only.

**Production gate `gq()`:** `function gq(e){return a.app.isPackaged?{status:"unavailable"}:e()}` (unchanged shape) wraps `quietPenguin` (`gq(iMr)`) and `wakeScheduler` (`gq(SMr)`); `rubberDuck` is `fMr()`, `framebufferPreview` `pMr()`.

**3p rule tables:** 203 -> 204 entries (+ `1215234211` forced). Rule counts: `remote` 86, `always` 41, `forced` 35, `when` 21, `forcedFor` 12, `computed` 5, `follows` 4.

**enable_local_agent_mode:** the merger anchor matches once; `function Oq(` occurs once in the merger's chunk and `quietPenguin:` sits 615 chars into it (inside the 4000-char window). The preference-defaults needle `quietPenguinEnabled:!1,louderPenguinEnabled:!1` matches once. All seven override keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`, `computerUseRollout`) are in the Zod schema. Gating unchanged: `quietPenguin` `gq(iMr)` (production gate + darwin/win32), `louderPenguin` `sMr()` (darwin/win32 + `4116586025`), `chillingSlothFeat` `yq()` and `chillingSlothLocal` `bjr()` return `{status:"supported"}`, `ccdPlugins` is `vq` (`{status:"supported"}`). No gap.

**Deployment keys (index.pre.js `flatKey:`):** 193 -> 196 (+4, -1): added `installedUpdateEnforcementEnabled`, `installedUpdateEnforcementHours`, `quickEntryFileSharingEnabled`, `quickEntryScreenshotsEnabled`; removed `toolPolicyEndpoint`.

#### New Flags in v3.1623.0

Audited against the v2.37337.1 extract (the last audited release; it reproduces the recorded registry, merger, schema, 3p-table and deployment-key counts). v2.42304.0 and v2.42304.2 were auto-released in between without an audit; their names (v2.42304.2: registry `wW()`, merger `pCr(e)`, production gate `Dxr()`, chunk `index.chunk-DOx99pQU.js`) appear only in the version-history row. One chunk still holds the registry, merger, Zod schema, 3p rule tables, GrowthBook store and reader exports: `index.chunk-6Ku8p4x3.js` (389 `index.chunk-*` files, was 343). Readers: bare `my` (boolean), `hy` (with default), `fy` (value), `Sy` (keyed value), `cy` (change listener), `ly` (observe), `uy` (peek gate, returns the raw store entry), `gy` (`readBooleanFeature`), `_y` (`peekBooleanFeature`), `xy` (network-fetch listener), `yy` (`isGrowthBookFreshWithin`). Features-store setter `oHt(e,t){Xv=t;let n=Yv;Yv=tHt(e);...}` (store `Yv`, tag `Xv`, transform `tHt`).

**Four new exports** (26 names in the export map `qv`, was 22):

| Export | Local name | What it does |
|--------|------------|--------------|
| `readEvaluatedFeature` | `FHt` | Registers the read, then returns `peekEvaluatedFeature(id)` |
| `peekEvaluatedFeature` | `IHt` | `{value}` only when the store entry's `source` is in `jHt=["defaultValue","force","experiment"]`, else `undefined` |
| `peekRuledBooleanFeature` | `PHt` | `"on"` / `"off"` / `"default_off"` / `"absent"`, `"off"` only for sources `force` / `experiment`; read by the custom-3p Claude API sign-in path |
| `areFeaturesFromNetworkFetch` | `LHt` | `Xv==="network"` |

The source allow-list means an entry written by our `growthbookOverrides` (`source:"cdb-override"`, `js/growthbook_overrides.js`) reads as absent through both evaluated readers; the same allow-list already made a `false` override read `"absent"` (not `"off"`) through `readBooleanFeature` / `peekBooleanFeature`. The evaluated readers have one caller today, the Cowork EDR switch (`y1r` / `b1r`): `580613960` (kill switch, boolean) plus the new blocked-vendors list `3675492805` (`{vendors:[...]}`, evaluated). The EDR integration is `platformSupported:!1` on Linux, so neither is reachable here.

**Sweep method** as for v2.19675.1, with 6-10 digit IDs; drop `160000` (a git file-mode literal `o.mode==="160000"`, not a flag). v3.1623.0 has **619** store-consulted IDs (516 call-shaped, 103 only through a const): +96, -17 against v2.37337.1 (the same sweep gives 540 on the v2.37337.1 extract: the 540-entry template plus `2358734848`, minus `1477483922`). 32 of the 96 were already present in v2.42304.x (tagged `(new since v2.37337.1)` in the template), 64 are new in v3.1623.0 (tagged `(new in v3.1623.0)`). Template `js/growthbook_overrides.js` 540 -> 619 (`CATALOG_EXPECTED` 619). `1477483922` still sits in the CCD gated-SDK snapshot staleness list (`...,"2048589233","1477483922","478602036"]`) and stays templated; `2358734848` (Hardware Buddy) is still consulted but stays out of the template, because `js/growthbook_overrides.js` forces it. Notable new IDs (each read at its call site):

| ID | Reader | What it gates | Patched? |
|----|--------|---------------|----------|
| `3215533343` | peek (`uy`), **only when the entry's `source==="override"`** (`H$a()`) | **Org restrictions** payload `{off:[...],folders:{mac:{...}}}`. `off` can switch off `auto_updates` (`disableAutoUpdates`, `autoUpdaterEnforcementHours`), `local_mcp` (`isLocalDevMcpEnabled`), `extensions` (`isDesktopExtensionEnabled`) and `extension_directory` (`isDesktopExtensionDirectoryEnabled`); the answers persist as the `orgRestrictions` / `orgFolders` preferences for 30 days (`vGt=2592e6`), are skipped in 3p mode (`su(K())`) and ignored for a setting pinned by machine-scoped managed config (`Wu`). The allowed-folders list is read with `rRn(H$a(),"mac")`, i.e. from the **`mac`** key on every OS, Linux included (upstream behavior). Our `cdb-override` entries cannot set it | No |
| `2368147223` | peek (`uy`), `value===!0` | Org-restrictions kill switch: true applies no org restriction (`V$a()`) | No |
| `1445006858` / `1385814901` | peek (`uy`), `value===!0` | Org restrictions: keep `auto_updates` out of the off list / skip the allowed-folders list | No |
| `259215703` | value (`fy(id,[])`, `g4i()`) | **GrowthBook Computer Use denied-apps list** (string array), merged with the user's `chicagoUserDeniedBundleIds` (`_4i()`); a non-list value blocks nothing and logs a warning. Only widens denial; no platform gate | No |
| `4258078265` | peek (`t._1`, chunk `index.chunk-C1xe-9fw.js`) | Built-in pptx/docx file viewer (`fileViewer.html`), `{ext:true}` map. Read only when `t.K5()` (`!app.isPackaged`) and no hardcoded main GrowthBook set, so a packaged build (every OS) never enables it from GrowthBook; the env override `CLAUDE_E2E_BUILTIN_VIEWERS` is read only in upstream's e2e test mode (`Bi()`). No platform gate | No |
| `3675492805` | evaluated (`IHt` / `FHt`) | Cowork EDR blocked-vendors list (see above); also a 3p `remote` key | No |
| `2371478310` | peek (`uy`) + boolean (`my`) | Not new (merger key `sideSessions` since before v2.37337.1). New: the **static registry** entry is `sideSessions:H7n()?tW:{status:"unavailable"}` (was hard `{status:"unavailable"}`): `H7n()` reads the flag (`R7n()`, `uy("2371478310")?.on===!0`) when a signed-in account has fresh GrowthBook data or the GrowthBook source is static (3p), else the value persisted by `[boot-side-sessions]` for the same account. New 3p rule `2371478310:{rule:"forced",value:!0}`, so side sessions are ON in 3p. No platform gate | No |

The rest carry a one-line note in the template (SSH engine / jump-host / Windows-host module gates, `/btw` child sessions, rate-limit auto-resume `2122024166` / `2810334838`, GitHub PR digest and merge-queue polling, simulator deny rules, plugin manifest checks, worktree pool and trust checks, message-stream coalescing, ...).

**Removed since v2.37337.1** (0 occurrences in the bundle, dropped from the template): `557784691` (`isShortCommandOptionsKillswitchOn`), `666373776` (SSH host autostart on non-gesture calls), `1201318643` / `2279300146` (SSH module gates), `291584251` (ssh2-only transport kill switch), `2099281725` (SSH host preconnect), `2862654137` (SSH remote worktree trust-key refresh), `4114957886` (SSH reattach default), `1295279269` (Code-tab OAuth per-token expiry), `1695017395` / `2755789005` / `2906430762` (plugin sync module gates), `3475553907` (unattended-serving auto-arm), `3488857202` (Code startup-failure results; the new `2000661115` is its kill switch), `3576697941` (`storeReadCache` boot latch), `3626967935` (remember a trusted remote folder from Settings; the merger key `trustedFolderSettingsConsent` now has kill switch `769947364`), `4236214729` (scratch-session folder offer).

**3p rule tables:** `z4t` + `B4t` -> `J9t` (132) + `Y9t` (71), 156 -> 203 entries. Rule counts now: `remote` 86, `always` 41, `forced` 34, `when` 21, `forcedFor` 12, `computed` 5, `follows` 4.

**Static registry `dW()`** (was `zW()`; supported const `tW`, production gate `$U()`, 5s-delay helper `vW`, gate-observer helper `hW`): 126 -> 135 keys. The maturity post-processor is gone: `dW()` returns its object literal directly (`return{launch:tW,...}`), and `surfaceTogglesPreview` (its only beta entry) has 0 occurrences in the bundle. New since v2.37337.1: `steerDetachField` (static `tW`) and the merger placeholders `simulatorMiniView`, `trustedFolderSettingsConsent`, `wslLocalFiles`, `wslPreview`, `wslRoutines` (already in v2.42304.x); new in v3.1623.0: `turnBoxAtReplies` (static `tW`), placeholders `copperLarkH`, `coworkTextNotTyped`, `sshBrowserPane` (`{status:"unavailable"}`). `computerUse` is `cMr()` (`gV()` plus the `3676943315` rollout gate, observed). **Async merger `WMr(e)`** (was `Svr(e)`), anchor `return{...dW(),...me}}`: 29 -> 36 override keys, + `simulatorMiniView`, `trustedFolderSettingsConsent`, `wslLocalFiles`, `wslPreview`, `wslRoutines` (Windows-only WSL keys are inert on Linux) and, new in v3.1623.0, `coworkTextNotTyped` and `sshBrowserPane` (`hW("sshBrowserPane",_N)?tW:{status:"unavailable"}`). **Zod schema `Out`** (was `sat`; validator `But(e)` = `Out.safeParse(e).success`): 127 -> 136, the same 10 additions and `surfaceTogglesPreview` removed; every registry key is in the schema, and `louderPenguin` is schema plus merger only.

**Production gate `$U()`:** `function $U(e){return a.app.isPackaged?{status:"unavailable"}:e()}` (unchanged shape) wraps `quietPenguin` (`$U(iMr)`), `wakeScheduler` (`$U(SMr)`), `rubberDuck` (`fMr()`, hardcoded unavailable inside) and `framebufferPreview` (`pMr()`, flag `1928275548` inside).

**enable_local_agent_mode:** the merger anchor `return{...dW(),...me}}` matches once; `function dW(` occurs once in its chunk (a second, unrelated `dW` lives in `index.chunk-B28ONDRu.js`, which the patch's per-chunk lookup ignores) and `quietPenguin:` sits 602 chars into it (inside the 4000-char window). The preference-defaults needle `quietPenguinEnabled:!1,louderPenguinEnabled:!1` matches once. All six override keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`) are in the Zod schema; `quietPenguin` is still `$U(iMr)` (production gate + darwin/win32) and `louderPenguin` still `sMr()` (darwin/win32 + `4116586025`). No gap.

**2026-10-21 - `computerUseRollout` added to the Patch 3 override (7 keys).** Runtime finding on the v3.1623.0 install (X11, Team account): the main process announced every `computer_*` tool over the remote-tools-device bridge, yet no chat offered them. The claude.ai SPA (same code in `ion-dist/assets/v1/shared-26-e5-eVUgi.js`) decides CU availability from the desktop's `computerUseRollout` feature, not from `computerUse`: `cD(webGateOn,rolloutStatus)` = `rolloutStatus==="supported"||rolloutStatus==="unavailable"&&webGateOn`, with `webGateOn` the account's web `chicago` statsig gate and `rolloutStatus` = `Wr(appFeatures,"computerUseRollout").status`; `lD(...)` then renders `organization` ("Computer use isn't available on the Team and Enterprise plans yet") for tier `raven` or `account` otherwise. Upstream's registry entry `computerUseRollout:lMr()` is `supported` only when `hW("computerUseRollout",ayr)` is true, i.e. `xV()` passes the Linux rollout flag `3676943315` and `chicago_config` (`1291166712`) `enabled`; otherwise `unsupported`/`not_enabled` (flag fetched) or `unavailable`. So on Linux `computerUse` was forced while `computerUseRollout` stayed `not_enabled`, and the web fell back to its own gate, which is off for Team/Enterprise. The key is in the Zod schema (`computerUseRollout:_g`, `_g` = union of `{status:"supported"}` and the unsupported/unavailable shapes). The SPA checks `complianceBlocked` first (`gD()`: web `taint:hipaa_regulated` AND (`__gb__2142364912` OR org mismatch) AND the desktop's `computerUseComplianceGate` supported), so an org compliance lock is unaffected by the override. Harness: `scripts/tests/linux/test-local-agent-mode-overrides.mjs`.

**Deployment keys (index.pre.js `flatKey:`):** 184 -> 193 (+10, -1): added `artifactsEnabled`, `artifactsDashboardEnabled`, `artifactsDesignEnabled`, `artifactsMotionEnabled`, `artifactsSlidesEnabled`, `disableDesktopLocalSessions`, `quickEntryDefaultShortcut`, `releaseChannel`, `skillScanningEnabled`, `sshConfigs`; removed `chatAdvancedFileAnalysisNetworkEnabled` (0 occurrences in the bundle).

#### New Flags in v2.37337.1

Audited against the v2.26454.0 extract (it reproduces the recorded 482 store-consulted IDs) and against the v2.31226.0 template (515 entries); v2.31226.1 was auto-released in between without an audit. One chunk still holds the registry, merger, Zod schema, GrowthBook store and reader exports: `index.chunk-ny8j26BQ.js` (343 `index.chunk-*` files, was 328). Readers: bare `My` (boolean), `Ny` (with default), `jy` (value), `Vy` (keyed value), `Ty` (change listener), `Ey` (observe), `Dy` (peek gate), `Py` (`readBooleanFeature`), `By` (network-fetch listener), `Ly` (`isGrowthBookFreshWithin`); dotted `.sZ` / `.cZ` / `.rZ` / `.aZ` / `.fZ` / `.dZ` / `.hZ` / `.gZ` / `.mZ` / `.uZ` elsewhere. **One new export** (22 names in the export map): `peekBooleanFeature` (`Fy`, returns `"on"` / `"off"` / `"absent"` without registering a read; `readBooleanFeature` now registers the read and then calls it). Features-store setter `lPt(e,t){ly=t;let n=cy;cy=iPt(e);...}` (store `cy`, tag `ly`, transform `iPt`).

**Sweep method** as for v2.19675.1. v2.37337.1 has **539** store-consulted IDs (452 call-shaped, 87 only through a const): +33, -8 against the v2.31226.0 template. Each new ID was read at its call site.

**33 new store-consulted IDs, all templated** (`js/growthbook_overrides.js`, 515 -> 540 lines, `CATALOG_EXPECTED` 515 -> 540, tagged `(new in v2.37337.1)`). Platform-bound: `1338660703` / `2897767209` (WSL), `2026670512` (Windows CoworkVMService pipe) and `3400412699` (app-scoped CU, macOS 15+) are inert on Linux; none needs a Linux patch. Notable ones:

| ID | Reader | What it gates | Patched? |
|----|--------|---------------|----------|
| `1338660703` | boolean (`My`) | New merger key **`wslMcp`**, merger slot `UW((()=>BW("wslMcp",_mr)))`; also `vmr(e){return e?.kind==="wsl"&&!_mr()}` skips the host MCP path for WSL hosts. WSL is Windows-only, inert on Linux | No |
| `2897767209` | boolean (`My`) | New merger key **`wslTerminal`** (`ymr`): integrated terminal for WSL sessions ("The integrated terminal is not available for WSL sessions yet." when off). Inert on Linux | No |
| `596004596` | boolean via `oW` (`jy(id,!1)===!0`) | New merger key **`simulatorScreenshotEditor`**: `function Qhr(){return(sW()||cW())&&oW("596004596")}` with `sW()` hardcoded false (iOS) and `cW()` = Android emulator gate `1118714395` | No |
| `1985233154` | boolean (`.sZ`) | Code tab CLI-session listing: `listCliSessions` / `openCliTail` return nothing / throw unless ON | No |
| `3184956269` | boolean (`.sZ`) + with default (`.cZ`) | MCP Apps host for host-loop Code sessions: sets `CLAUDE_CODE_MCP_APPS_HOST=1` and marks app-hosted local MCP servers | No |
| `3488857202` | boolean (`.sZ`) | Sets `CLAUDE_CODE_STARTUP_FAILURE_RESULTS=1` for the Code CLI and holds the startup-failure result before the first turn | No |
| `348738776` | boolean (`My`) + observed (`Ey`) | Claude in Chrome: ON lifts the org latched-off block (`admin_off`) for 1p accounts | No |
| `346871663` | `isFeatureEnabled` (dynamic import) | Refuses to write a task file that is hard-linked to another file | No |
| `144153584` | boolean (`.sZ`) | Browser data import waits for the `browser_data_import` / `cowork_browser_pane` capability when ON | No |

The rest carry a one-line note in the template: single-export kill-switch modules `1731450842` (`isSshLoginByFileKillswitchOn`), `1846651524` (`isPromptAskerCheckKillswitchOn`), `2227247507` (`isRemotePolicyCaseFoldKillswitchOn`), `3457044425` (`isKillFarewellKillswitchOn`), `356538592` (`isDaemonDialCheckKillswitchOn`); `123886377` (Hardware Buddy feed compaction), `1346252221` (`gitfileGoneDropDisabled`), `1968338882` (remote-file committed-digest dedupe skip), `2037470163` (SSH sleep-redial defer), `2158738188` (org/account file roots), `2323591725` (imported system prompt carry-over, default ON), `2711562102` (dev-server autoPort retargeting, default ON), `2768029720` (terminal command check time limit, read as `"off"`), `2782756997` (artifact view snapshot path, default ON), `3475553907` (unattended-serving auto-arm, read as `"on"`), `3736295273` (`pathGoneDisabled`), `3805388752` (app-menu entry, observed for menu rebuild), `3868149774` (launch-preview user agent), `3916121268` (`vetTrackingRef` probe), `4113347374` (SSH engine selection, observed), `61799151` (Cowork host-home path mapping), `875864311` (`lastTurnCutShort`, default ON).

**Removed in v2.37337.1** (0 occurrences in the bundle, all dropped from the template): `1509063663` (SSH subagent meta.json listing), `215427465` / `2155261209` / `3697006730` (SSH reattach kill-switches), `3062400929` (skipped-block card kill-switch), `386883921` (plugin sync module gate), `4199850343` (SSH expired-credentials recovery), `581786799` (SSH transcript-sync kill-switch). `1477483922` still sits in the CCD gated-SDK snapshot staleness list (`Om=[...,"1477483922","478602036"]`) and stays templated. `2358734848` (Hardware Buddy) is still consulted but stays out of the template, because `js/growthbook_overrides.js` forces it.

**3p rule tables:** `S0t` + `C0t` -> `z4t` (100) + `B4t` (56), 145 -> 156 entries. Rule counts now: `remote` 60, `always` 30, `forced` 28, `when` 20, `forcedFor` 12, `computed` 4, `follows` 2. Seven of the new store-consulted IDs are `remote` keys: `1731450842`, `2227247507`, `2323591725`, `2768029720`, `3457044425`, `3736295273`, `3868149774`.

**Static registry `zW()`** (was `kW()`; yukonSilver hoist `b_r()`, post-processor `xvr()` with beta list `Tfr` still just `surfaceTogglesPreview`, supported const `AW`, production gate `OW()`, 5s-delay helper `UW`, gate-observer helper `BW`): 122 -> 126 keys. New: `folderWorktreesListedDiscard` (static supported `AW`), plus placeholders `simulatorScreenshotEditor`, `wslTerminal`, `wslMcp` (`{status:"unavailable"}`, resolved by the merger). `computerUse` is `R_r()` (`qV()` plus the `3676943315` rollout gate, observed). **Async merger `Svr(e)`** (was `emr(e)`): 26 -> 29 override keys, +`wslTerminal`, `wslMcp`, `simulatorScreenshotEditor`. **Zod schema `sat`** (was `Mrt`; validator `Zh(e)` = `Vit.safeParse`): 123 -> 127, the same 4 additions; every registry key is in the schema, and `louderPenguin` is schema plus merger only.

**enable_local_agent_mode:** the merger anchor `return{...zW(),...oe}}` matches once, `function zW(` occurs once in its chunk and `quietPenguin:` sits 548 chars into it (inside the 4000-char window). The preference-defaults needle `quietPenguinEnabled:!1,louderPenguinEnabled:!1` matches once. All six override keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`) are in the Zod schema; `quietPenguin` is still `OW(P_r)` (production gate + darwin/win32) and `louderPenguin` still `L_r()` (darwin/win32 + `4116586025`). No gap.

**Deployment keys (index.pre.js `flatKey:`):** 183 -> 184 (+2, -1): added `chatAdvancedFileAnalysisNetworkEnabled` (3p, `@next`) and `developerModeEnabled` (1p and 3p, `@next`, hot-applied); removed `toolPolicyRules` (0 occurrences in the bundle).

#### New Flags in v2.31226.0

Audited against v2.26454.2, which kept every v2.26454.0 name (its registry chunk is `index.chunk-8USaQkZf.js`) and reproduces the recorded counts: 482 store-consulted IDs, 136 3p rule entries, 119 registry keys, 120 schema keys. One chunk still holds the registry, merger, Zod schema, GrowthBook store and reader exports: `index.chunk-DmW0Li4q.js` (328 `index.chunk-*` files, was 289). Readers: bare `Fy` (boolean), `Iy` (with default), `Py` (value), `Hy` (keyed value), `Oy` (change listener), `ky` (observe), `Ay` (peek), `Vy` (network-fetch listener), `Ly` (`readBooleanFeature`, was `CNt`), `BMt` (`backgroundRefreshSpread`); dotted `.YY` / `.XY` / `.KY` / `.qY` / `.eX` / `.$Y` / `.nX` elsewhere. No export added or removed (21 names in the export map). Features-store setter `bMt(e,t){fy=t;let n=dy;dy=hMt(e);...}` (store `dy`, tag `fy`, transform `hMt`, still the `hardcodedMainGrowthBookFeatures()` + `growthBookRemoteAllowedKeys()` filter); the add_growthbook_overrides sub-patch B setter regex matches it once.

**Sweep method** as for v2.19675.1. v2.31226.0 has **515** store-consulted IDs (434 call-shaped, 81 only through a const): +34, -1. Each new ID was read at its call site.

**34 new store-consulted IDs, all templated** (`js/growthbook_overrides.js`, 482 -> 515, tagged `(new in v2.31226.0)`). Only `2124129656` is platform-bound (Windows MSIX); none needs a Linux patch. Notable ones:

| ID | Reader | What it gates | Patched? |
|----|--------|---------------|----------|
| `1078033889` | value === true (`YU`, hoisted `udr`) + observe (`ky`) | New merger key **`iosSimulatorDuo`**: `IW((()=>NW("iosSimulatorDuo",ddr)))` with `function ddr(){return XU()&&YU(udr)}` and `function XU(){return!1}`, so it resolves `{status:"unavailable"}` on every platform (inert) | No |
| `1908184743` | `readBooleanFeature` (`Ly`) | `dispatchLocalTasksOff:()=>Ly("1908184743")==="on"&&W().type!=="3p"&&!ny()` - `"on"` refuses creating Dispatch scheduled tasks on this computer; sibling of the `2357012936` Dispatch scheduled-tasks-off switch | No |
| `2124129656` | boolean (`.YY`) | MSIX deployment-log "baseline" read on a version's first launch (telemetry, behind `isMsix`) - **Windows only, inert on Linux** | No |
| `3424654946` | boolean (`Fy`) | Update-channel picker (`latest` / `stable`): `function fqr(){return dqr()&&Fy("3424654946")}` with `function dqr(){return!1}` - inert | No |
| `4274920779` | boolean w/ default ON (`Iy`) | Sets `CLAUDE_CODE_AUTOUPDATER_DISABLED_BY_HOST=1` in the Code CLI env, unless 3p, `autoUpdate.disabled`, or the user env sets `DISABLE_AUTOUPDATER` / `DISABLE_UPDATES` / `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` | No |
| `2222745432` | boolean (`.YY`) | Host worktree write guard `guardKnownOff`: `t.YY("2222745432")\|\|!t.YY("2393677837")`; also a 3p `forced` ON key | No |
| `3038984622` | boolean w/ default ON (`.XY`) | `sessionOwnsLinkedLoopbackPort` check; also a 3p `forced` OFF key | No |
| `3106428025`, `3787437232`, `4276454100` | boolean (`.YY`) | Remote control: kept live across an update quit (`remoteControlLiveAtUpdateQuit`, needs `3188054034`), restore at launch / after sign-in (reports `"flag_off"`; `4267904482` is its kill switch), failed-link-process tracking kill switch | No |
| `2939838186`, `4055864154` | boolean (`.YY`) | SSH to a **Windows** host: shell panes on a Windows OpenSSH host (`sshWindowsHost`), and an inverted PowerShell gate (`pwshAllowed:m.hasPwsh&&a.t()`). `4055864154` was a 3p `remote` rule key only before | No |
| `3922223025` | boolean (`.YY`) + observed | UI-surface serving for host-loop sessions: `mayServe(t){return t.hostLoopMode===!0&&!e.tO(t)&&t.sessionType!=="chat"&&e.YY("3922223025")}` | No |

The rest carry a one-line note in the template: `144321860` (`createFileDisabled`), `163170856` (git self-check memo), `396417011` (carried routine mode), `557784691` / `1984014873` / `3062400929` (single-export kill-switch modules `isShortCommandOptionsKillswitchOn` / `isSkippedBlockRestoreKillswitchOn` / `isSkippedBlockCardKillswitchOn`), `659073223` (previous-profile auto-import), `912981541` (`request_cowork_directory` card skip), `1295279269` (Code-tab OAuth per-token expiry), SSH `1509063663` / `1672337201` / `1959693801` / `2279300146` / `3110215237` / `3496370689` / `4199850343`, `1786315608` (`gitSuffixWorkerDisabled`), `2064610596` (subagent text in transcript reads), `2607171605` (`printCallGuardEnabled`), `2766090483` (3p history import, memory category), `4261020843` (lenient plugin `hooks.json` parsing).

**Removed in v2.31226.0:** `1548082979` (SSH routine permission allowance), dropped from the template. The SSH `create_scheduled_task` auto-deny now has no flag; it is decided by host-run availability (`hostRunsAvailable()` / `hostRunsReady()`). `1477483922` still sits in the CCD gated-SDK snapshot staleness list (`xm=[...,"1477483922","478602036"]`) and stays templated. `2358734848` (Hardware Buddy) is still consulted but stays out of the template, because `js/growthbook_overrides.js` forces it.

**3p rule tables:** `v0t` + `y0t` -> `S0t` (92) + `C0t` (53), 136 -> 145 entries, none removed or changed. +6 `remote` (`144321860`, `396417011`, `659073223`, `1885697743`, `3603781487`, `4100354330`), +3 `forced` (`2222745432` ON, `2393677837` ON, `3038984622` OFF). Rule counts now: `remote` 52, `always` 28, `forced` 28, `when` 19, `forcedFor` 12, `computed` 4, `follows` 2.

**Static registry `kW()`** (was `DH()`; yukonSilver hoist `npr()`, post-processor `$pr()` with beta list `ocr` still just `surfaceTogglesPreview`, supported const `yW`, production gate `_W()`, 5s-delay helper `IW`, gate-observer helper `NW`): 119 -> 122 keys. New: `folderWorktrees` and `folderWorktreesRemote` (static supported `yW`), plus the `iosSimulatorDuo` placeholder (`{status:"unavailable"}`). Every other entry is rename-only; `computerUse` (`bpr()`, was `Wpr()`) has the same body. **Async merger `emr(e)`** (was `wmr(e)`): 25 -> 26 override keys, +`iosSimulatorDuo` (inert, see `1078033889`). **Zod schema `Mrt`** (was `Eit`; validator `tg(e)` = `frt.safeParse`): 120 -> 123, the same 3 additions; every registry key is in the schema, and `louderPenguin` is schema plus merger only.

**enable_local_agent_mode:** the merger anchor `return{...kW(),...ne}}` matches once, `function kW(` occurs once in its chunk and `quietPenguin:` sits 553 chars into it (inside the 4000-char window). The preference-defaults needle matches once. All six override keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`) are in the Zod schema; `quietPenguin` is still `_W(gpr)` (production gate + darwin/win32) and `louderPenguin` still `ypr()` (darwin/win32 + `4116586025`). No gap.

**Deployment keys (index.pre.js `flatKey:`):** 179 -> 183 (+4, -0): `claudeCodeSettings`, `coworkFileReadCheck`, `toolPolicyEndpoint`, `toolPolicyRules`.

#### New Flags in v2.26454.0

Audited against v2.19675.1. One chunk now holds the registry, merger, Zod schema, GrowthBook store and reader exports: `index.chunk-NdV98byZ.js` (289 `index.chunk-*` files, was 264; single family, double-quoted literals). Readers: bare `Oy` (boolean), `ky` (with default), `Dy` (value), `Py` (keyed value), `Cy` (change listener), `wy` (observe), `Ty` (peek), `Ny` (network-fetch listener), `CNt` (`readBooleanFeature`); dotted `.qJ` / `.JJ` / `.WJ` / `.GJ` / `.QJ` / `.ZJ` / `.eY` elsewhere. **One new export** (20 total): `backgroundRefreshSpread` (`TNt`), which reads the value flag `1087396298`. Features-store setter `tNt(e,t){dy=t;let n=uy;uy=XMt(e);...}` (store `uy`, tag `dy`, transform `XMt`).

**Sweep method** as for v2.19675.1 (direct call-shaped reads plus consts passed to a call in the same chunk). The v2.19675.1 extract reproduces the recorded 450; v2.26454.0 has **482** store-consulted IDs (+34, -2). Each new ID was read at its call site.

**34 new store-consulted IDs, all templated** (`js/growthbook_overrides.js`, 450 -> 482, tagged `(new in v2.26454.0)`). Notable ones:

| ID | Reader | What it gates | Patched? |
|----|--------|---------------|----------|
| `600735300` | boolean (`Oy`) | **Connector sign-in finished in the app** (new merger key `mcpFinishInApp`): a claude.ai connector (remote MCP) OAuth sign-in completes from the `claude://` link. Off in 3p, with `disableDeepLinks` or with the new managed key `disableConnectorSignInInApp` | No |
| `3485864475` | boolean + observe | `humbleSky` (host routines, new merger key; `CLAUDE_E2E_HUMBLE_SKY` also forces it) | No |
| `2357012936` | `readBooleanFeature` | Dispatch scheduled-tasks-off switch (`"on"` blocks Dispatch scheduled tasks) | No |
| `2694357830`, `114137935` | boolean (const) | iOS/Android simulator: tools always-load by dev intent (`alwaysLoadOnDevIntents`: `ios_app` / `android_app` / `react_native_app` / `flutter_app`) and the device-claim note when another session uses a booted device | No |
| `2706827450`, `3943711615` | boolean (const) | Remote Computer Use (`[remote-cu]`): same-identity grant-release kill switch, cross-org/account guard override | No |
| `3188054034`, `4267904482`, `1932334991` | boolean / value | Remote control (rc-serve): start gate with the org remote-control policy, a switched-off override, and the max number of bridges restored at launch (default 4) | No |
| `1087396298` | keyed value (`Py`) | Background GrowthBook refresh spread (`earlyMaxMinutes` 0..30, `lateDelayMaxSeconds` 0..40) | No |
| `1675873863` | boolean w/ default ON | Earlier-sessions import / recovery from the Claude Code CLI; also a new 3p `remote` key | No |
| `2533965962` | boolean | Session file placement kill switch; also a new 3p `remote` key | No |
| `3626967935` | boolean | Remember a trusted remote folder from Settings, browse-and-add trusted folder | No |
| `3949689394` | boolean w/ default ON | Claude in Chrome `cicCanUseToolEnabled` | No |

The rest (SSH kill switches `215427465` / `2155261209` / `2154436814` / `2114555806` / `2443135235` / `1775569896` / `3974406784`, git and worktree kill switches `1607913098` / `2426766406` / `3165386771` / `480673358` / `975160870`, `1154150157` session mirrors, `1885697743` added-folder links, `292113176` PR poll cadence, `325676259` signed session file copy, `3285376524` auto-mode escalation, `2620213359`, `3271506809`) carry a one-line note in the template.

**Removed in v2.26454.0:** `2683764500` (wait for the CLI process to exit during session teardown) and `2685067074` (`earlyWindowShow` latch; the `earlyWindowShowLatched` preference is gone too). Both dropped from the template. `1477483922` is still in the CCD gated-SDK snapshot staleness list (`Dp=[...,"1477483922","478602036"]`) and stays templated. `2358734848` (Hardware Buddy) is still consulted but stays out of the template, because `js/growthbook_overrides.js` forces it.

**3p rule tables:** they are two objects, `v0t` (83 entries; was `XJt`, 82) and `y0t` (53; was `ZJt`, 54), 136 in total as before. The v2.19675.1 note calls them one object. Changes: +`1675873863` and +`2533965962` as `remote`, `3356268835` moved from `always` to `computed` (role `coworkConfig`), -`1229755686` (`always`; gone from the bundle), -`2685067074` (`forced`). Rule counts now: `remote` 46, `always` 28, `forced` 25, `when` 19, `forcedFor` 12, `computed` 4, `follows` 2.

**Static registry `DH()`** (was `FU()`; yukonSilver hoist `Epr()`, post-processor `Cmr()`, beta list `Wcr` still just `surfaceTogglesPreview`, supported const `_H`, production gate `hH()`, 5s-delay helper `PH`): **+10 keys** (109 -> 119 top-level keys, counted by a bracket-matched parse; the v2.19675.1 note says 111). New entries: `ccdMcpTurnOnSshHost`, `ccdSshStartsWithoutBlockedPlugins`, `terminalShellReported` (all static supported), `copperLarkA` / `copperLarkB` (`Qfr()`: supported when the app origin is https), `copperLarkC` / `copperLarkD` (static unavailable), plus static placeholders for three new merger keys. **Async merger `wmr(e)`** (was `zir(e)`; the v2.19675.1 row names it `wir`): 22 -> 25 override keys, +`humbleSky` (`3485864475`), +`mcpFinishInApp` (`600735300`, waits 5s + GrowthBook settled), +**`trayIcon`** (`Yfr()`: **Linux-aware**. On Wayland (`--ozone-platform=wayland` or a Wayland session) it asks `/usr/bin/busctl --user` for `org.kde.StatusNotifierWatcher.IsStatusNotifierHostRegistered`, with a 500 ms race; only an explicit `false` reports `{status:"unsupported",reason:"This desktop session has no system tray host, so no tray icon is shown",unsupportedCode:"unsupported_session"}`, and a missing busctl or a timeout counts as supported). **Zod schema `Eit`** (was `Ntt`): 110 -> 120 keys, the same 10 additions; every registry key is in the schema, and `louderPenguin` is schema plus merger only.

**enable_local_agent_mode:** the merger anchor `return{...DH(),...te}}` matches once, `quietPenguin:` sits 509 chars into `DH()`, which is inside the 4000-char verification window. The preference-defaults needle matches once. All six override keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`) are in the Zod schema. No gap.

**Deployment keys (index.pre.js `flatKey:`):** 176 -> 179 (+3, -0): `disableConnectorSignInInApp` (1p, app-behavior only, undocumented), `microsoftAuthDefaultAccount` (3p enum `enabled` / `disabled`, Windows-only behavior), `quickWriteEnabled` (1p, app-behavior only, undocumented; it gates the `sableOtter` helper). No scope or enum changed on any existing key. The pinned catalog in `js/extra_settings_main.js` is 179 keys.

#### New Flags in v2.19675.1

Audited against v2.9939.4 (auto-released, never audited) and against the v2.7032.0 template. GrowthBook chunk `index.chunk-D8Nq_uL4.js` (264 `index.chunk-*` files, single family, double-quoted literals); readers `jb` (boolean), `Mb` (with default), `Ab` (value), `Lb` (keyed value), `Eb` (change listener), `Db` (observe), `Ob` (peek), `Ib` (network-fetch listener); dotted forms `.fG` / `.pG` / `.lG` / `.gG` / `.yG` elsewhere. **Two new exports** (19 total): `readBooleanFeature` (`aPt`, returns `"absent"` / `"on"` / `"off"`, used by the Cowork EDR kill-switch `580613960`) and `getLastGrowthBookNetworkFetchAtMs` (`oPt`).

**Sweep method (v2.19675.1).** Store-consulted = an ID passed to a call directly (`[\w$]+(?:\.[\w$]+)*\(["`]ID["`][,)]`) **or** held in a const (`V="ID"`) whose name is passed as a call argument in the same chunk. 450 store-consulted IDs on v2.19675.1, 409 on v2.9939.4. Then context-check every candidate: each of the 66 templated below was read at its call site.

**3p defaults moved into one rule table.** The separate defaults maps (`ERt` forced-ON, `DRt` builtin-browser, `kRt` session-host) and the remote-allowed-keys set are now ONE object `XJt` in the registry chunk, `{<id>:{rule:...}}` with unquoted numeric keys: 136 entries - `remote` 44 (the remote-allowed keys), `always` 30, `forced` 26, `when` 19 (conditions `selfHostedSessions`, `autoModeCode`, `autoModeCodeOrBypassDisabled`, `autoModeCowork`, `builtinBrowserEnabled`, `claudeInChromeEnabled`, `featureDiscoveryDisabled`, `alwaysStartWithDefaultModel`, `titleNeedsCli`), `forcedFor` 12 (groups `builtinBrowser`, `sessionHostDevice`), `computed` 3 (`defaultModel`, `restrictedModelBanner`, `sessionHostDownloads`), `follows` 2 (`scheduledTasksEnabled`). `nYt(pred)` builds the forced maps from it, and `dYt(cfg)` picks one by `selfHostedSessions` / `builtinBrowserEnabled`. 56 of the 136 IDs appear only in this table (not store-consulted, not templated).

**66 IDs templated** (`js/growthbook_overrides.js`, 387 -> 450):

- **23 already present in v2.9939.4** (never templated, since the v2.9939.4 bump was not audited; tagged `(new since v2.7032.0)`): `1023672235`, `1169442571`, `1195339376`, `1293892711`, `1453979703`, `1479464684`, `1753075645`, `1835121223`, `2120747855`, `2486083521`, `2600626699`, `3014178965`, `3067718716`, `3169491220`, `3778108436`, `3835830802`, `4175551826`, `418268624`, `4288313598`, `562073731`, `822840158`, `857846362`, `958249077`.
- **43 new in v2.19675.1** (tagged `(new in v2.19675.1)`). The notable ones:

| ID | Reader | What it gates | Patched? |
|----|--------|---------------|----------|
| `3676943315` | boolean (`jb`) | **Upstream's own Linux Computer Use gate.** `process.platform==="linux"&&!jb("3676943315")` -> CU unavailable; `cir()` (`computerUse` static entry) reports `"Computer use is not yet enabled for this account"` (`not_enabled`) when it is off; the per-platform switch is `case"linux":return jb("3676943315")` (Windows: `40173473`) | Our CU patch bypasses it for tool registration, chats and Cowork; see `fix_computer_use_linux`. Not for Code sessions under a chats-only rollout (`1291166712` with `enabled:false` and `alsoEnabledFor`): upstream's `handleToolCall` preamble then needs this flag, `2461748452` and the organization answer, else it refuses with "Computer use is not available here right now" (checked on v19.39161.7). Opt-in switch: Settings -> Extra -> Computer Use -> Options -> Computer Use in Code sessions |
| `2461748452` | boolean | **Computer Use Code-tab rollout.** Read only for Code sessions while Computer Use is not enabled generally: `e.codeTab===!0&&Y("2461748452")` in the availability core (v19.39161.7) | Not forced by default; the same switch forces it together with `3676943315` |
| `580613960` | `readBooleanFeature` | Cowork EDR integration kill-switch (absent / on / off), next to the new `coworkEDRIntegration` / `coworkEDRIntegrationVendor` managed keys | No |
| `3052534774` | boolean + observe | Main window title follows the page title (`setTitle`), observed live | No (interacts with `fix_profile_window_title`) |
| `1934308538` | boolean | Dispatch memory migration (preview / migrate to a project / export) | No |
| `443705147` | boolean + value | Dispatch for enterprise orgs (`{allowEnterprise:true}`) | No |
| `4237076858` | boolean | Spare-session prewarm (1p only, not in the sandbox VM) | No |
| `1328180239` | value === true | iOS/Android simulator rules added to Code auto mode | No |
| `982984741` | value | Model / maxTokens (256..4096) override for a helper LLM call (`sableOtter`) | No |
| `1201318643`, `1293892711`, `1209626463`, `1548082979`, `2600626699`, `3538168636`, `3697006730`, `770138930` | boolean / with default | SSH transport, reattach (siblings of the `CLAUDE_DESKTOP_SSH_REATTACH` env override) and remote-worktree trust gates | No |

The remaining new ones (session git-root grouping `136539590`, archive-keeps-family `2631345040`, side-session siblings `513873720` / `2906028114`, prewarm, CLI version-gated capabilities `1417542257`, OAuth identity re-check `2818396951`, ...) carry a one-line note in the template.

**Removed in v2.19675.1:** `1800160441` (skills org-block latch), `3183093548` (plugin scan-hidden upload stubs) - both templated, dropped. `4217215889` (OS entry points / Dock jump list) was already gone in v2.9939.4 and is dropped from the template too. `1477483922` is no longer read on its own but still sits in the CCD gated-SDK-snapshot staleness list (`Hp=[...,"1477483922","478602036"]`, observed), so it stays templated.

**Static registry `FU()`** (was `OU()` in v2.9939.4, `wH()` in v2.7032.0; post-processor `Rir`, production gate `CU()`, quietPenguin inner `iir`): 99 -> 111 distinct keys vs v2.9939.4. New entries: `computerUseRollout` (`lir()`: supported when the CU rollout flag is readable and on, else `not_enabled`), `computerUsePerAppAccess` (**Linux-aware**: on Wayland `{status:"unsupported",reason:"A Wayland session shares the whole screen"}`, else supported), `chromeExtensionInstall` (static `{status:"unsupported",reason:"No per-user Chrome extension install mechanism",unsupportedCode:"unsupported_platform"}`), `ccdRestartRemoteClaudeCode`, `chillingSlothRemoteFilePreview`, `sideSessionProposalWorktreePick`, `simulatorNativeViewPerPane`, `simulatorNativeViewPopout`, `simulatorPopoutShortcuts`, and the static placeholders (`{status:"unavailable"}`) of three new merger keys. **Async merger `wir(e)`** (was `a4n(e)`): 19 -> 22 override keys, +`epitaxyMcpAppPane`, +`nestedArchiveKeepsFamily`, +`sableOtter` (gated by `982984741` + the `sableOtterEnabled` preference); also carries `ccdTeleportSnapshot`.

**Deployment keys (index.pre.js `flatKey:`):** 181 (v2.9939.4) -> 176. Added since the v2.7032.0 catalog: `claudeInChromePasswordManagersEnabled` (server-derived, hidden), `inferenceGatewayManagedClaudeCode`, `sharingEndpoint` (all three since v2.9939.4), `coworkEDRIntegration`, `coworkEDRIntegrationVendor` (device management only, hidden), `deniedPluginMcpServers`. Retired (now in upstream's retired-keys list with a replacement note): `deviceToolsEnabled` and the seven `selfHostedCredential*` / `selfHostedOidc*` keys, which moved onto the `inferenceCredential*` / `inferenceIdp*` keys. The pinned catalog in `js/extra_settings_main.js` is 176 keys.

#### New Flags in v2.7032.0

33 IDs appear that were absent from v2.2553.1; **all 33 are store-consulted** and templated in `js/growthbook_overrides.js`. 27 are read call-shaped, 6 through a hoisted const (`1234686386`, `1709366921`, `1800160441`, `3042392253`, `3469616823`, `3656976882`). Four further new IDs sit only in the 3p/self-hosted defaults map `_It` (`1417478306`, `2344289156`, `2479960717`, `3716359568`) and are not templated. The deployment-mode remote-allowed-keys set (`gIt`, was `vPt`) grows 26 -> 34 IDs, all of them also store-consulted. Reader shapes: bare `Ox`/`kx`/`Dx`/`Px`/`xx`/`Sx`/`Cx` in the GrowthBook chunk (`index.chunk-CxyX_nIQ.js`), dotted `.ez`/`.tz`/`.ZR`/`.QR`/`.az`/`.iz` elsewhere.

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `299664339` | boolean w/ default ON (`.tz`) | Conversation asides - passes the inline asides plugin options to sessions | No |
| `478602036` | boolean (`.ez`) | `unattendedBuiltinToolTrim` in the fork-session flag snapshot | No |
| `568988794` | boolean w/ default ON (`.tz`) | Local-session turn delegation (`turnIsDelegated`) | No |
| `575160718` | boolean w/ default OFF (`.tz`), inverted | Installed-plugins watcher semantic-digest reload kill switch | No |
| `725990316` | boolean w/ default ON (`kx`) | Adds `pluginsScope` to the minted credential; replaces `1689023552` | No |
| `922243720` | boolean w/ default ON (`.tz`) | Verified-cwd realpath check for AWF read-only tools | No |
| `1234686386` | boolean (const) | Device-companion sub-gate; inert, its parent check is hardcoded `false` | No |
| `1240761070` | boolean (`.ez`) | SSH failure-remedy kill switch (drops `review_host_key` and similar remedies) | No |
| `1439993118` | boolean w/ default ON (`kx`) | OAuth v2: clear the cached identity and retry after `refresh_rejected` | No |
| `1533587495` | boolean (`.ez`) | Pending-permission re-notify below the context-token threshold | No |
| `1593661558` | boolean w/ default OFF (`.tz`), inverted | CCD commands/agents list SWR + install-query wait kill switch | No |
| `1709366921` | boolean (const, `isFeatureEnabled`) | EXDEV copy gate for cross-device rename swaps | No |
| `1800160441` | boolean (const) | Skills org-block latch, sibling of `3656976882` | No |
| `1991650828` | boolean (`e.ez`) | Shell agent-socket kill switch (`isShellAgentSocketKillswitchOn`) | No |
| `2018643766` | boolean (`.ez`), inverted | git source-ref fetch memo / `--porcelain` fetch kill switch | No |
| `2405551282` | boolean w/ default ON (`.tz`) | Stamped-proof check mode: `enforce` vs `observe` | No |
| `2521146974` | boolean (`.ez`) | git status-cache warm-up mode: `revert` vs `prime` | No |
| `2675972342` | boolean w/ default ON (`.tz`) | Auto-mode classifier stand-down for force-ask tools | No |
| `2716316020` | boolean (`.ez`) | Worktree tombstone lane kill switch | No |
| `2766542666` | boolean (`e.ez`), inverted | Base-branch sync before a PR autofix, kill switch | No |
| `3042392253` | boolean w/ default ON (const, `.tz`) | `ccdBaseBranchSync` host tool (merge base into the session branch) | No |
| `3059213726` | boolean (`.ez`) | Session title suggestions (`offerSessionTitle`, persisted `titleOffers`) | No |
| `3126429675` | boolean w/ default OFF (`.tz`/`.ZR`), inverted | Remote-plugin enabled-state SWR / app-owned roots kill switch | No |
| `3162918178` | boolean w/ default ON (`.tz`) | CCD folder setup tools (`request_directory`/`change_directory`/`propose_branch`) | No |
| `3216202605` | boolean w/ default ON (`e.tz`) | Sleep auto-resume offer, with `4044603026` | No |
| `3469616823` | boolean (const) | Skill-creation org-block override (skips the `blocked_by_org_*` lockout) | No |
| `3484205914` | boolean w/ default ON (`.tz`) | Built-in tool availability gate, sibling of `2300874989`/`1486104550` | No |
| `3656976882` | boolean (const) | Skills availability gate (per-account `blocked_by_org_admin` tracking) | No |
| `3664723602` | boolean (`.ez`) | Code-session `BROWSER` shim over the `ccd-br` socket; honours `authentication.disableDeepLinks` | No |
| `3778508830` | boolean (`.ez`) | Parallel git checkout workers: half the cores (2..8) instead of 2..16 | No |
| `4018447017` | boolean (`.ez`) | Skill folder mount/upload path gate | No |
| `4082309721` | boolean (`.ez`) | git worktree warm-up sub-gate, sibling of `3000061192`/`630659907` | No |
| `4267385443` | boolean (`.ez`), inverted | git `hooksPath`/`worktreeConfig` memo kill switch | No |

**Removed in v2.7032.0:** 5 IDs are gone, all templated: `1689023552` (credential `pluginsScope`, superseded by `725990316`), `1904135164` (plugin download `moveExistingAside`), `2309422447` (`mergeMessageBufferIfActive`), `2800354941` (3p defaults-map entry for deterministic list sorting) and `2941281426` (CLI file checkpointing). One never-templated defaults-map ID also left (`3762988844`).

Template 359 -> 387 (`CATALOG_EXPECTED` bumped): +33, -5.

**Feature (registry/schema) changes in v2.7032.0:** **added 6**, removed 0. Static registry `TV()` -> `wH()`, 89 -> 95 entries; Zod schema `e8e` -> `$5e` (validator `Eg(e)` = `R5e.safeParse`, was `pg`/`z6e`), 90 -> 96 keys, still a non-strict `.partial()` object co-located with the registry in `index.chunk-CxyX_nIQ.js`; the extra schema key is still `louderPenguin`. None of the new entries is platform-gated:

| Feature | Registry value | Notes |
|---------|----------------|-------|
| `keepAwake` | `PV()?hH:{status:"unavailable"}` | `PV()` = `workspace.keepAwakeEnabled!==false` (the new `keepAwakeEnabled` deployment key) |
| `conversationFolderGrants` | `hH` | Always supported |
| `inlinePastes` | `hH` | Always supported |
| `sideSessionOfferCloudStart` | `hH` | Always supported |
| `mcpScheduledTaskAlwaysAllow` | `W().type==="3p"&&!yKn()?{status:"unavailable"}:hH` | 3P-conditional |
| `mcpScheduledTaskApprovalLifetime` | `W().type==="3p"&&xKn()?hH:{status:"unavailable"}` | 3P-only (the new `mcpScheduledTaskApprovalLifetimeDays` key) |

The merger `QBn(e)` -> `qYn(e)` keeps the same 17 override keys over 16 destructured slots (`sessionPrOwnership` still shares `ccdGitEngine`'s slot, flag `959099749` via `EH(IV)`; slot `f` = `kYn()` is still dead). Helpers: 5s-delay probe `DV` -> `EH`, yukon+delay `NBn` -> `DYn`, production gate `mV()` -> `pH()` (same shape, electron var `a`), supported const `gV` -> `hH`, yukonSilver hoist `nBn()` -> `YJn()`, maturity post-processor `ZBn()` -> `KYn()` (beta list `OLn` -> `hKn`, still just `surfaceTogglesPreview`). The production gate still wraps exactly `plushRaccoon`, `quietPenguin`, `wakeScheduler` and `surfaceTogglesPreview` (plus the hardcoded-unavailable `rubberDuck` getter `hYn()`). `chillingSlothFeat` (`SJn()`) and `chillingSlothLocal` (`TJn()`) still return supported, `ccdPlugins` is `hH`, `computerUse` is `fYn()` (darwin/win32 set, Linux unsupported), `louderPenguin` is `dYn()` = darwin/win32 + flag `4116586025`.

**enable_local_agent_mode in v2.7032.0:** all remaining anchors verified present with exactly one match across the staged bundle - Patch 1's darwin/win32 quietPenguin inner (`lYn()`, consumed as `quietPenguin:pH(lYn)`), Patch 1b's `case"darwin":case"linux":return"unix"` mapper, Patch 3's merger pattern (only `return{...wH(),...v}}` matches and `wH()` is registry-verified: `quietPenguin:` sits 345 chars into its body), Patch 4's `quietPenguinEnabled:!1,louderPenguinEnabled:!1`, and the `["anthropic-client-os-platform",r.default.platform]` header guard. All 6 Patch 3 override keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`) are in the 96-key Zod schema, and all but `louderPenguin` are in the registry. **Patch 3n was retired in this bump**: `resolveSshControllerForMcp` became the module-level function `My(e){if(e)return m.r(e)}`, still gate-free, and 3n only asserted that absence, so it is removed per Rule 4/6 (`EXPECTED_PATCHES` is now 6). CU chicago family intact (`2486083521`, `1291166712`, `1346958739`, `40173473`, plus the reconcile listener `36693946`); buddy `2358734848` present. **add_growthbook_overrides** sub-patch B still matches exactly once, on the features-store setter `jDt(e,t){ix=t;let n=rx;rx=EDt(e);...}` (was `cTt`/`Vb`/`Hb`/`rTt`), and `EDt(e)` is still the deployment-mode `hardcodedMainGrowthBookFeatures()` + `growthBookRemoteAllowedKeys()` filter (hardcoded map `hIt`, allowed-keys set `gIt`).

**Deployment-key schema in v2.7032.0:** 178 `flatKey`s (in `index.pre.js` and in `index.chunk-CxyX_nIQ.js`), up from 171 - 8 added, 1 removed. `js/extra_settings_main.js` carries all 178. Added: `inferenceIdpOidc` + `inferenceIdpAuthFlow` (a new `external-idp` value of `inferenceCredentialKind` - the user's own OIDC token sent to the gateway or Bedrock proxy; the Entra broker flow is documented as not supported on Linux), `keepAwakeEnabled`, `claudeCodeProcessWrapperEnabled` (start the Code tab's Claude Code through the Claude Code managed-settings `processWrapper` launcher; macOS and Linux only), `codeAllowedRepositories`, `deviceToolsEnabled` (self-hosted only), `disableLocalConfigCache` and `mcpScheduledTaskApprovalLifetimeDays`. Removed: `selfHostedOidcTokenStorage`. Eight keys dropped the `@next` marker and now carry `availableInVersion:"2.2553.0"` (`allowedPluginMcpServers`, the four `builtinBrowser*` keys, `importThirdPartyHistoryIntoOrgUUID`, `inferenceBedrockRegion`, `inferenceCredentialHelperWindows`).

#### New Flags in v2.2553.0

78 IDs appear that were absent from v1.49585.0; **69 are store-consulted** (templated in `js/growthbook_overrides.js`), 8 are 3p-defaults-map-only (`1002481325`, `1119418671`, `2477702615`, `2774291247`, `2831057674`, `3088953445`, `3762988844`, `3809766863` - unquoted keys in `yPt`/`bPt`/`uPt`/`pPt`) and 1 (`3310072118`) sits only in the deployment-mode remote-allowed-keys set `vPt`. Reader shapes: bare `fx`/`px`/`dx`/`vx`/`ax`/`ox`/`sx` in the GrowthBook chunk (`index.chunk-BHnyA0sz.js`), dotted `.bI`/`.xI`/`._I`/`.vI`/`.TI`/`.wI` elsewhere.

**Sweep the dot-separated allowed-keys string too.** `vPt=new Set("3602629573.3436441689....1130670564".split("."))` packs 26 flag IDs into ONE quoted literal, so a `["\`](\d{6,10})["\`]` sweep misses every ID that lives only there and reports it as removed. `4055864154` and `3310072118` are exactly that case.

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `21606909` | boolean w/ default ON (`px`) | App-menu **Alt+letter mnemonics** - hidden `Alt+<initial>` accelerators appended to each top-level submenu open that menu | No |
| `126748301` | boolean w/ default ON (`.xI`) | Built-in CLI tool-name list gate, read next to the `PreToolUse` hook check | No |
| `270847253` | boolean w/ default ON (`.xI`) | Code-tab session-management MCP tool group - OFF marks that group unavailable | No |
| `275501886` | listener (`.TI`) + latch | Sentry DWOC drop kill-switch - latches the `sentryDwocDropDisabledLatched` preference and is observed live; also a 3p defaults-map key | No |
| `323247490` | boolean w/ default ON (`.xI`, hoisted `Le`) | `[git]` `core.hooksPath` discovery via `git config -z --list --name-only` | No |
| `341781248` | boolean w/ default ON (`.xI`) | Side-sessions event injection sibling gate, with `3025587613` / `3531612483` | No |
| `386883921` | value w/ default ON (`._I`) | Plugin sync module gate, third of the `3183093548` / `2294160313` trio | No |
| `500434831` | boolean (`.bI`) | Worktree pool fast-acquire kill-switch | No |
| `539375764` | boolean w/ default ON (`.xI`) | PR author-association module gate, with `846970509` / `599480072` | No |
| `599480072` | boolean w/ default ON (`.xI`) | PR/CI module sibling of `539375764` | No |
| `630659907` | boolean (`.bI`) | Worktree overlay-gate kill-switch - ON stops waiting for the overlay before checkout | No |
| `666373776` | boolean (`.bI`) | SSH host autostart on non-gesture calls - ON drops `withholdAutostart` for warm-up calls | No |
| `846970509` | boolean (`.bI`) | PR/CI module boolean sibling of `539375764` / `599480072` | No |
| `1130670564` | boolean (`fx`) | In-app-browser log persistence for non-Anthropic pages - ON (like 3p) stops persisting them; also in `vPt` | No |
| `1240280160` | boolean (`.bI`) | Worktree checkout-mode sibling gate, read with the `1754160972` mode config | No |
| `1308449919` | boolean (`.bI`) + observed (`.wI`) | Session activity-ledger collection kill-switch, live | No |
| `1341990989` | boolean w/ default ON (`.xI`) | Code-tab MCP tool-set gate, sibling of `270847253` / `2015900644` / `3556866454`; also in `vPt` | No |
| `1486104550` | boolean w/ default ON (`.xI`) | Remote-control session MCP verb gate, sibling of `2300874989`; also in `vPt` | No |
| `1496761016` | boolean w/ default ON (`.xI`) | **Terminal panel tools** - OFF answers "The Terminal panel tools are turned off for this app or organization; use Bash if it is available."; also in `vPt` | No |
| `1517059896` | boolean w/ default ON (`.xI`) | CLI version-floor gate, third of the `96832454` / `2153038254` family | No |
| `1552109632` | boolean (`.bI`) | Worktree entry-claims kill-switch | No |
| `1606273333` | boolean w/ default ON (`.xI`) | Scheduled-task MCP tool gate | No |
| `1689023552` | boolean w/ default ON (`.xI`) | CCD credential **plugins scope** - adds `pluginsScope` to the minted token | No |
| `1699596383` | boolean (`fx`) | Scheduled-task "unreachable" result classification; also in `vPt` | No |
| `1847129881` | boolean (`.bI`, hoisted `vt`) | Device Cowork **artifact list** tool - ON announces the newer list-artifacts tool instead of the `1947305033` one | No |
| `2001396010` | boolean (`.bI`, hoisted `Va`) | `[remote-file]` outputs commit kill-switch - ON refuses staged file commits with `disabled` | No |
| `2015900644` | boolean w/ default ON (`.xI`) | Code-tab MCP tool-set gate, sibling of `270847253` / `1341990989` / `3556866454`; also in `vPt` | No |
| `2057990550` | boolean w/ default ON (`.xI`, hoisted `Jf`) | **`ccd_settings` MCP tools** - `get_settings` / `set_setting` over the Code tab preferences; also in `vPt` | No |
| `2071783254` | boolean (`.bI`) | `isNetworkWaitKillswitchOn` - its own single-export module | No |
| `2088149064` | value (`dx` via the `zRn` wrapper, hoisted `KRn`) | Device-companion platform sub-gate, same wrapper as `1118714395`; inert - its `tV()` prefix is hardcoded `false` | No |
| `2161994580` | boolean w/ default ON (`.xI`) | **`ccd_view` MCP tools** - `show_pane` / `close_pane` / `get_layout`; also in `vPt` | No |
| `2240013170` | boolean (`.bI`) | Automatic session title check after a turn | No |
| `2278171137` | boolean (`.bI`) | Disclaimed-cwd TCC preflight kill-switch | No |
| `2280348969` | boolean (`.bI`) | CLI process-group reap gate | No |
| `2300874989` | boolean w/ default ON (`.xI`) | Remote-control session MCP verb gate, sibling of `1486104550`; also in `vPt` | No |
| `2303338333` | boolean w/ default ON (`.xI`, behind `areFeaturesLoaded`) + observed (`.wI`) | Archived-session hints in list results | No |
| `2375401243` | boolean w/ default ON (`.xI`) | Shell-quoting heuristic for host-to-VM path rewriting | No |
| `2487484738` | boolean (`.bI`) | Sets `CLAUDE_CODE_ENABLE_BG_SHELL_PRESSURE_REAP=1` in the local-agent CLI env | No |
| `2661075028` | boolean (`fx`) | **`coworkCopperHeron`** async merger override - gated behind watch-record being enabled, which is darwin/win32 only, so **inert on Linux** | No |
| `2683764500` | boolean (`.bI`) | Wait for the CLI process to exit during session teardown | No |
| `2696933583` | boolean w/ default ON (`.xI`, hoisted `ko`) | **ccd editor MCP tools** - `open_in_editor` / `reveal_path` / `request_keep_awake`; also in `vPt` | No |
| `2753512555` | boolean w/ default ON (`.xI`) | Teleport-to-cloud handoff tool; also requires claude.ai product features | No |
| `2787764107` | keyed config value (`vx`, hoisted `C7`) | Held-routine-release device-reconnect config - `enabled` / `minIntervalSeconds` / `minGapSeconds` | No |
| `2825088777` | boolean (`.bI`, hoisted `d`) | `[remote-cu]` remote computer-use control - longer resolution-cache TTL and lock lease when ON | No |
| `2862654137` | boolean (`.bI`) | SSH remote worktree trust-key refresh, sibling of `581786799` | No |
| `2917981554` | boolean (`.bI`, hoisted `Tt`) | UNC path allowance when opening a connected folder in the Cowork VM; also a 3p defaults-map key | No |
| `2948506237` | boolean (`fx`) | Auth callback nonce mismatch tolerance - ON accepts a callback whose nonce does not match | No |
| `2961678273` | boolean (`.bI`) | `[logRetention]` transcript-retention sweep kill-switch - ON reports `skipped:"disabled"` | No |
| `3000061192` | boolean (`.bI`) | Legacy shadow-git scan, read with `4286026368` / `630659907` | No |
| `3093754864` | boolean w/ default ON (`.xI`) | Session auto-archiving decision module gate | No |
| `3223040764` | boolean w/ default ON (`.xI`) | **claude-in-chrome MCP tool set** for Cowork VM sessions | No |
| `3419852220` | boolean (`.bI`) | Relaunch auto-resume switch-off - ON reports `switched_off` and resumes nothing after a relaunch | No |
| `3512519265` | boolean (`.bI`) | CLI force-end kill-switch on update - ON leaves still-running CLIs alone | No |
| `3523350481` | boolean (`.bI`) | Worktree index-heal kill-switch | No |
| `3556866454` | boolean w/ default ON (`.xI`) | Code-tab MCP tool-set gate, sibling of `270847253` / `1341990989` / `2015900644`; also in `vPt` | No |
| `3608536666` | value (`dx` via the `zRn` wrapper, hoisted `WRn`) | Device-companion platform sub-gate, same wrapper as `1118714395`; inert - its `tV()` prefix is hardcoded `false` | No |
| `3649943861` | boolean (`fx`) | `claude://` **artifact deep links** - opens `/artifact/<id>` routes from the custom scheme | No |
| `3721849379` | boolean w/ default ON (`.xI`) | CCD OAuth token renew-ahead margin | No |
| `3791538283` | boolean (`fx`, behind `isGrowthBookFreshForCurrentAccount`) | Space memory keyless-device path | No |
| `3832912485` | boolean w/ default ON (`px`, hoisted `DUn`) | `[browser-live-preview]` socket discovery | No |
| `3958333548` | boolean w/ default ON (`px`) | In-app browser reuse for a path that is not a live session | No |
| `3977864451` | boolean w/ default ON (`px`) | Agent-emulated viewport reset at turn end | No |
| `4036648294` | boolean w/ default ON (`px`) | **`ccdConnectorTools`** async merger override - `W().type!=="3p"&&px("4036648294",!0)` | No |
| `4092838515` | boolean w/ default ON (`.xI`, hoisted `ma`) | **Storage MCP tools** - `get_storage_usage` and the 30/60/90-day inactive-worktree cleanup; also in `vPt` | No |
| `4100354330` | boolean (`.bI`) | Session link-classification kill-switch | No |
| `4236214729` | boolean (`.bI`) | Scratch-session folder offer on first spawn | No |
| `4255448834` | boolean (`fx`) | Code **project** deep link - ON hands `claude://` project links to the fallback route | No |
| `4279816466` | boolean w/ default ON (`px`) | Media permission requests carry `securityOrigin` / `mediaTypes` into the permission check | No |
| `4286026368` | boolean (`.bI`) | Shadow-git fetch-refspec check kill-switch | No |

**Removed in v2.2553.0:** 17 IDs are gone. Nine were store-consulted and templated: `629684104`, `748063099`, `751369921`, `1323782925`, `2216901299`, `2339084909`, `2720310975`, `3646818354`, `3783846612`. Eight were never templated (defaults-map- or allowed-keys-only): `232278890`, `693564285`, `890748467`, `954625922`, `3070110303`, `3150971238`, `4083972287`, `4272200640`.

Template 299 -> 359 (`CATALOG_EXPECTED` bumped): +69, -9.

**Feature (registry/schema) changes in v2.2553.0:** **added 16**, removed 0. Static registry 73 -> 89 entries; Zod schema (`e8e`, validator `m8e`; was `C1e`/`N$e`) 74 -> 90 keys, still a non-strict `.partial()` object co-located with the registry in `index.chunk-BHnyA0sz.js`. The extra schema key is `louderPenguin`, which lives only in the merger. New entries:

| Feature | Registry value | Notes |
|---------|----------------|-------|
| `telescopeBridge` | `{status:"unavailable"}` static | Async merger override `DV(LB)` = flag `2864556627` |
| `ccdConnectorTools` | `{status:"unavailable"}` static | Async merger override `DV(ILn)` = not-3p AND flag `4036648294` |
| `chillingSlothSshPuttyKeyConversion` | `{status:"unavailable"}` static | Async merger override `IBn()` = `convertsPuttyKeys()` AND `selectSshTransport()==="openssh"`; no flag |
| `coworkCopperHeron` | `yBn(Xz)` (darwin/win32 gate) | Async merger override `bBn(Xz)`; needs watch-record enabled + flag `2661075028`. **Unsupported on Linux**, same platform set as `coworkWatchRecord` |
| `ccdLandingTools` | `qBn("ccdLandingTools",Azn)?gV:{status:"unavailable"}` | `Azn()` = local-session policy readable and not disabled, AND `chillingSlothFeat` supported |
| `ccdMcpVerbsMidTurn` | `gV` | Always supported |
| `ccdPluginSourceRouting` | `gV` | Always supported |
| `openWithConsentAnyLanding` | `gV` | Always supported |
| `seededKind` | `gV` | Always supported |
| `sendNowEscalation` | `gV` | Always supported |
| `sideSessionProposalPicks` | `gV` | Always supported |
| `turnDiscardedEvent` | `gV` | Always supported |
| `desktopHome` | `QOe(K())===void 0?{status:"unavailable"}:gV` | Driven by the managed `desktopHome` deployment key |
| `selfHostedSessions` | `uC(xV)?gV:{status:"unavailable"}` | Driven by the new `selfHostedUrl` managed-config block |
| `selfHostedCowork` | `SV()?gV:{status:"unavailable"}` | Same block |
| `iosSimulatorAccessibilityReader` | `EBn()` | macOS-only `unsupported_platform`, shares `iosSimulator`'s getter |

Gate reshuffles: `chillingSlothFeat` (`kzn()`) and `chillingSlothLocal` (`Mzn()`) still return `{status:"supported"}` unconditionally; `computerUse` is still `vBn()` -> `zz()` = `Rz.has(process.platform)` over `new Set(["darwin","win32"])`; `louderPenguin` is still `_Bn()` = darwin/win32 + flag `4116586025`. The iOS/Android simulator entries left the production gate (see above). **Linux-facing registry entries worth knowing** (both present since v1.49585.0, unchanged): `quickEntryGlobalShortcut` = `Tzn()`, which reports `unsupported_session` with "Global keyboard shortcuts require the GlobalShortcuts desktop portal, which this Wayland session does not provide"; and `popoutTitleBarOverlay` = `wBn()`, which reports `unsupported_session` "Pop-out title bar overlay is not available under Wayland" whenever `--ozone-platform=wayland` or a Wayland session is detected. The beta-maturity list `OLn` still holds the single entry `surfaceTogglesPreview`.

**enable_local_agent_mode in v2.2553.0:** all anchors verified present with exactly one match across the staged bundle - Patch 1's darwin/win32 gate resolves to the quietPenguin inner `function hBn(){return process.platform!=="darwin"&&process.platform!=="win32"?{status:"unavailable"}:{status:"supported"}}` (registry consumes it as `quietPenguin:mV(hBn)`, dev-build-only as before), Patch 1b's `case"darwin":case"linux":return"unix"` mapper (`kLn`) + `FB.files[kLn("linux")][e]` index both present once, Patch 3's merger pattern matches only `return{...TV(),...v}}` and `TV()` is registry-verified, Patch 3n's `resolveSshControllerForMcp(e){if(e)return m.r(e)}` is still gate-free (flag `1496676413` absent from the bundle), Patch 4's `quietPenguinEnabled:!1,louderPenguinEnabled:!1` matches once, and the `["anthropic-client-os-platform",r.default.platform]` header guard is present. All 6 Patch 3 override keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`) are in the 90-key Zod schema. CU chicago family intact (`2486083521`, `1291166712`, `1346958739`, `40173473`); buddy `2358734848` present. No patch edit needed. **add_growthbook_overrides** sub-patch B still lands on the features-store setter `cTt(e,t)` and wraps the transform call `rTt(e)`, which is still the deployment-mode hardcoded-features filter.

**Deployment-key schema in v2.2553.0:** 171 `flatKey`s in `index.pre.js`, up from 143 in v1.49585.0 - 28 added, none removed. `js/extra_settings_main.js` carries all 171. The additions: a self-hosted execution block (`selfHostedUrl`, `selfHostedCredentialKind`, `selfHostedOidc`, `selfHostedOidcAuthFlow`, `selfHostedOidcTokenStorage`, `selfHostedToken`, `selfHostedCredentialHelper`, `selfHostedCredentialHelperTtlSec`, `selfHostedCredentialHelperTimeoutSec`, `selfHostedCredentialHelperSilentRefreshEnabled` - all `visibility:"internal-only"`, `executionTarget:"selfHosted"`); session retention (`chatSessionRetentionDays`, `coworkSessionRetentionDays`, `codeSessionRetentionDays`, `sessionRetentionHold`); model controls (`defaultModelEffort`, `alwaysStartWithDefaultModel`, `modelCatalogEnabled`, `modelCatalogUrl`); credential-helper variants (`inferenceCredentialHelperArgs`, `inferenceCredentialHelperWindows`); `inferenceFoundryBaseUrl`; `allowedPluginMcpServers`; `coworkVmIpv6Enabled`; `desktopHome`; `scheduledTasksEnabled`; `sshTransport`; `dangerousMaxVersion`; and the 1p-scoped `importThirdPartyHistoryIntoOrgUUID`.

#### New Flags in v1.49585.0

8 IDs appear that were absent from v1.46388.2; **all 8 are store-consulted** (templated in `js/growthbook_overrides.js`). No new 3p-defaults-map-only or remote-allowed-keys-only IDs. Reader shapes: bare `Jx`/`Yx`/`qx`/`Qx`/`Wx`/`Gx`/`gyt` in the GrowthBook chunk (`index.chunk-EgDgo76G.js`), dotted `.pk`/`.mk`/`.uk`/`.dk`/`._k`/`.gk` elsewhere.

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `30891128` | boolean (`Jx`, hoisted `Dti`, re-exported as `.Gt`) | rc-serve **tool hosts offered** gate - `toolHostsOffered` / `wantsGitEntry` in the remote-control serve device module; quartet with `1183214304`/`3764441751`/`1410651677` | No |
| `946844604` | boolean (`.pk`) | Cowork memory remote sync v2 - `Li()` = flag AND `canSyncCoworkMemoryRemotely()` AND not HIPAA-restricted; the sync entry point answers `refusal:"flag_off"` when OFF | No |
| `1550954491` | boolean w/ default ON (`Yx`, hoisted `Bri`) | Bare **Alt-key tap opens the main menu popup** (`before-input-event` state machine on the main and design webContents, `Dmi?.("keyboard")`); modifier combos and auto-repeat pass through | No |
| `1986048577` | value (`.uk(id,72e5)`, hoisted `Zt`) | `resolveRoutineSheetLateWindowMs` - routine (scheduled task) sheet late window, default 2h, clamped to 60s..24h, `<=0` disables | No |
| `2595385640` | boolean (`.pk`) | Session-storage inventory telemetry - `folderWalkAllowed()`, sibling of the `1028094019` emitter gate | No |
| `3076393065` | boolean (`.pk`, hoisted `ss`) | **`ccd_window` MCP tools** - `open_session_in`, `close_split`, `set_sidebar_collapsed`, `get_window_layout` (split-view layout of Code sessions; layout only, nothing is sent to the other session) | No |
| `3576697941` | listener (`Wx` via the latch helper `xen`) | **`storeReadCache` boot latch** - a flip writes the `storeReadCacheLatched` preference, read back at boot by `kz()` next to `earlyWindowShow`/`bootPlaceholder`; sibling of the `2685067074` `earlyWindowShowLatched` latch | No |
| `3634338308` | peek (`gyt(id)?.value===!0`) on every network fetch (`Tyt`) | **Cowork local-tasks kill-switch** - `HEn()` latches the `coworkLocalTasksOffLatched` preference; while latched (and not 3p) the yukonSilver chain `IEn()` returns `{status:"unsupported",reason:"Your organization's Cowork settings don't allow tasks to run on this computer.",unsupportedCode:"disabled_by_org_policy"}`. Un-latches only when the flag reads false AND the account is signed in with fresh GrowthBook data (`VEn()`). Templated as **DO NOT ENABLE** | No |

**Removed in v1.49585.0:** `2079084046`, `2129861473`, `3635490728` - all three were 3p-defaults-map-only (unquoted keys in the deployment-mode hardcoded flag map), never store-consulted, never templated. **No store-consulted flag disappeared**; every one of the 291 v1.46388.2 template IDs is still read in v1.49585.0.

Template 291 -> 299 (`CATALOG_EXPECTED` bumped): +8, -0.

**Feature (registry/schema) changes in v1.49585.0:** **added 2** - `coworkScheduledTaskRepoint` (static `Hz`, always supported) and `localSessionsWithoutGit` (static `Hz`, always supported). **Removed 0.** Static registry 71 -> 73 entries; Zod schema (`C1e`, symbol `sh`, was `N$e`/`xh`) 72 -> 74 keys, still a non-strict `.partial()` object and now co-located with the registry in `index.chunk-EgDgo76G.js`. Merger override object unchanged at 13 keys with the same composition. Gate reshuffles: none; `chillingSlothFeat` (`aEn()`) and `chillingSlothLocal` (`sEn()`) still return `{status:"supported"}` unconditionally, `computerUse` is still `KEn()` -> `AR()` = `lyn.has(process.platform)` over `new Set(["darwin","win32"])`, `louderPenguin` is still `GEn()` = darwin/win32 + flag `4116586025`. The only behavioural additions are the Cowork local-tasks kill-switch (`3634338308`, above) and the new `computerUseAppScoped` probe timing (`pDn()`, see Overview item 2). The beta-maturity list `Ewn` still holds the single entry `surfaceTogglesPreview`.

**enable_local_agent_mode in v1.49585.0:** all anchors verified present with exactly one match across the staged bundle - Patch 1's darwin/win32 gate resolves to the quietPenguin inner `function UEn(){return process.platform!=="darwin"&&process.platform!=="win32"?{status:"unavailable"}:{status:"supported"}}` (registry consumes it as `quietPenguin:Vz(UEn)`, dev-build-only as before), Patch 1b's `case"darwin":case"linux":return"unix"` mapper (`Dwn`) + `.files[Dwn("linux")][e]` index both present once, Patch 3's merger pattern matches only `return{...Jz(),...m}}`, Patch 3n's `resolveSshControllerForMcp` is still gate-free (flag `1496676413` absent from the bundle), Patch 4's `quietPenguinEnabled:!1,louderPenguinEnabled:!1` matches once, and the `["anthropic-client-os-platform",...platform]` header guard is present. All 6 Patch 3 override keys are in the 74-key Zod schema. CU chicago family intact (`2486083521`, `1291166712`, `1346958739`, `40173473`); buddy `2358734848` present. No patch edit needed. **add_growthbook_overrides** sub-patch B still lands on the features-store setter `nyt(e,t)` and wraps the transform call `Zvt(e)`, which is still the deployment-mode hardcoded-features filter (`hardcodedMainGrowthBookFeatures()` + `growthBookRemoteAllowedKeys()`).

**Deployment-key schema in v1.49585.0:** unchanged - 143 `flatKey`s in `index.pre.js` (and the same 143 duplicated in `index.chunk-EgDgo76G.js`), identical set to v1.46388.2; `js/extra_settings_main.js` catalog stays at 143 (version stamp bumped). The 3p-dir resolver (`lW()`: `CLAUDE_USER_DATA_DIR` pins userData, else the `-3p` sibling) and the mode decision (`WG(e)`: chooser-disabled / persisted `deploymentMode` `"1p"` escape hatch / hybrid-pointer / persisted) are byte-for-byte the same logic as v1.46388.2. The `inferenceProvider` schema node gained a `values:{mantle:{availableInVersion:"1.13576.0"}}` support annotation; `mantle` (Bedrock Mantle) has been in the provider Set (`["anthropic","gateway","vertex","bedrock","mantle","foundry"]`) since before v1.46388.2 but is not offered by the panel's enum options, which list only `gateway`/`vertex`/`bedrock`/`foundry`/`anthropic`.

#### New Flags in v1.46388.2

66 IDs appear that were absent from v1.40609.0; **53 are store-consulted** (templated in `js/growthbook_overrides.js`), 12 are 3p-defaults-map-only and 1 (`4055864154`) sits only in the deployment-mode remote-allowed-keys set. Reader shapes: bare `wS`/`TS`/`CS`/`OS`/`vS`/`yS`/`rvt` in the GrowthBook chunk, dotted `.aD`/`.oD`/`.nD`/`.rD`/`.lD`/`.cD` elsewhere.

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `96101707` | boolean (`wS`) | **`multiAccount`** static registry gate - `!U().authentication.disableMultiAccount&&wS("96101707")`; also read by the account-switch path via a dynamic `isFeatureEnabled` import | No |
| `96832454` | boolean w/ default ON (`.oD`) | CLI version-floor gate, sibling of `2153038254` (module holding the `2.1.x` CLI version constants) | No |
| `28927217` | boolean w/ default ON (`TS`, hoisted `Ufr`) | Launch preview last-frame cache - persists `preview-last-frames` JPEG records under userData | No |
| `160242894` | boolean (`.aD`) | SSH connect fast-path gate (module exporting the `CLAUDE_DESKTOP_SSH_CONNECT_FASTPATH` switch, next to `816856638`/`98041341`) | No |
| `283281522` | boolean w/ default ON (`TS`) | Browser-pane sibling gate next to the `2464731750` `request_access` tool | No |
| `458990115` | boolean (`.aD`, hoisted `At`) | Folder-access routine-scoped standing - ON drops the routine grant anchor (session standing only) | No |
| `570403704` | boolean (`.aD`, hoisted `Rr`, try/catch) | Device attestation v2 - `anthropic-beta` header path gate; also listed in the 3p remote-allowed-keys set | No |
| `613003975` | boolean (`.aD`) | `transcriptReadsInWorker` - transcript reads on a worker thread | No |
| `706068684` | boolean w/ default ON (`TS`) | Code turn-complete notification summary body; also in the remote-allowed-keys set | No |
| `848696239` | boolean (`wS`, hoisted `Mxr`) | Remote outputs sync dry-run, pairs with `2906979861` | No |
| `994878011` | boolean (`.aD`) | `isSleepRedialKillswitchOn` - its own single-export module | No |
| `1028094019` | boolean (`.aD`) | Daily session-storage inventory telemetry emitter gate | No |
| `1085129406` | boolean (`.aD`) | Session activity ledger collection for attended local sessions (`activityLedger.setCollecting`) | No |
| `1239409407` | boolean w/ default ON (`TS`) + observed (`yS`) | App-menu Open Folder item (Ctrl+Shift+O); a flip rebuilds the menu | No |
| `1287897741` | boolean (`.aD`) | `isTurnEndSendHoldDisabled` - CLI stdin turn-end send-hold kill-switch | No |
| `1395094573` | boolean (`wS`, hoisted `yor`) | Relogin session revive - immediate release-drain gate | No |
| `1595132361` | boolean (`.aD`) | Sets `CLAUDE_CODE_QUESTION_EXTENDED=1` in the local-agent CLI env | No |
| `1603637451` | value (`.nD(id,{})`) | Skills folder limits config - `skillMdMaxBytes`/`assetMaxBytes`/`maxFilesPerSkill`/`maxSkillsPerFolder`/`folderBudgetBytes`/`frontmatterMaxBytes`/`resendSettleMs`, clamped | No |
| `1645353060` | boolean w/ default ON (`.oD`) | `decideCliBinaryForSpawn` - managed CLI binary selection together with `762798616` | No |
| `1701404423` | boolean (`wS`, hoisted `wor`) | Bridge WebSocket pong-timeout reconnect-reason classification (`overloaded`/`reset_silent`/`rotated` vs `gate_off`) | No |
| `1776348311` | boolean (`.aD`) | Unattended-session tool availability gate ("This tool is unavailable in unattended...") | No |
| `1781903805` | boolean w/ default ON (`TS`, hoisted `jbn`) | **`codeSessionKeepAwake`** - registry entry `lB()?CB:{status:"unavailable"}`; power-save blocker during Code turns | No |
| `1923867086` | boolean (`.aD`) + listener (`.cD`) | Terminal scrollback log + `read_terminal` tool; OFF stops the scrollback log live | No |
| `1925932989` | boolean w/ default ON (`.oD`) | Session tool-set gate in the spawn-options module | No |
| `2071326072` | boolean (`wS`, hoisted `Dor`, inverted) | Bridge reconnect backoff kill-switch - ON disables the backoff schedule | No |
| `2096326160` | boolean (`.aD`, hoisted `oa`) | Remote-file device-path staging lookup skip, sibling of `3783846612` | No |
| `2153038254` | boolean w/ default ON (`.oD`) | CLI version-floor gate, sibling of `96832454` | No |
| `2365358358` | boolean (`.aD`) | `ccd_sidebar` MCP tools - list/create/rename/delete groups, move sessions, pin, unread, mark completed | No |
| `2371478310` | boolean (`.aD`/`wS`) | **`sideSessions`** - `start_session`/`hand_off_to_session` MCP tools + the new async merger override `kB(()=>wS("2371478310"))` | No |
| `2394039067` | boolean (`.aD`) | Git credential posture legacy fallback for read/push/fetch/scrub | No |
| `2464838160` | boolean (`.aD`) | Lazy worktree start for attended sessions (`resolveLazyWorktreeStart`) | No |
| `2537760906` | boolean (`.aD`) + defaults-map key | Scheduled-task pending-permission auto-deny after the wait budget | No |
| `2755789005` | boolean (`.aD`) | Plugin sync module gate, sibling of `1695017395`/`2906430762` | No |
| `2767293802` | boolean w/ default ON (`TS`, hoisted `SMn`) + observed (`yS`) | Edit-menu command claim by pop-out panes (`claimEditCommands`/`releaseEditCommands`) | No |
| `2798169495` | boolean (`.aD`) | Batch file-read request gate (`invalid`/`too_large`/`too_many`/`not_signed_in` outcomes) | No |
| `2877254163` | value (`.nD(id,"off")`) | Worktree warm mode - `off`/`stubs`/`full` | No |
| `2906979861` | boolean (`wS`, hoisted `jxr`) | Remote outputs sync enable, pairs with the `848696239` dry-run | No |
| `2921739883` | value (`CS(id,null)`, hoisted `Eor`) | Bridge reconnect backoff config - `min_ms`/`max_ms`/`stable_ms` | No |
| `2941281426` | boolean (`.aD`) | CLI `enableFileCheckpointing` + rewind-files path | No |
| `2974609625` | keyed config value (`.rD`) | Scheduled-task promotion thresholds - `enabled`/`minRunsObserved`/`minObservedDays` and `bound*` variants | No |
| `3019665678` | boolean w/ default ON (`TS`) | Code-tab credential re-mint fallback | No |
| `3025587613` | boolean w/ default ON (`.oD`) | Side-sessions event injection (`permission_mode_changed`/`permission_mode_clamped`), with `3531612483` | No |
| `3043546415` | value (`rvt` peek at startup + `yS` observe) | `[EventLogging]` telemetry credential mode - `cookie`/`bearer`/`off` | No |
| `3166359512` | boolean (`.aD`, hoisted `fn`) + listener (`.cD`) | Memory-item inventory dispatcher gate (`isOn`/`observe`) | No |
| `3372259263` | boolean (`.aD`, hoisted `Gr`, try/catch) | Device attestation v2 mint gate; also in the remote-allowed-keys set | No |
| `3527441323` | boolean (`wS`) | Google auth deep-link fallback timer - 60s `did-become-active` watchdog when `claude://` is the registered handler (next to `743194442`) | No |
| `3531612483` | boolean w/ default ON (`.oD`) | Side-sessions event injection, with `3025587613` | No |
| `3724674924` | boolean (`wS`, via `_bn()`) + defaults-map key | **`wslForkSession`** async merger override (`kB(_bn)`); Windows-only feature, inert on Linux | No |
| `3783846612` | boolean (`.aD`, hoisted `aa`) | `[remote-file]` staged commit path | No |
| `3931589559` | boolean (`.aD`, hoisted `c`) | Remote-bash outputs root under userData (`outputs` + `.trash-` sweep) | No |
| `4039294468` | boolean (`.aD`) | Plugin backfill module gate, sibling of `3183093548`/`2294160313` | No |
| `4041267332` | value (`.nD(id,9e5)`) | CLI job-cleanup idle timeout ms (0 = off except for unattended sessions) | No |
| `4044603026` | boolean (`.aD`) | Terminal shell integration (`terminal-shell-integration` dir) | No |

**3p-defaults-map-only (NOT templated):** `147471044`, `151700879`, `232278890`, `520984675`, `693564285`, `890748467`, `1144854707`, `1179150525`, `2079084046`, `2971093051`, `3635490728`, `4083972287`, plus `4112513247` (seeded ON when `builtinBrowserEnabled`). Each appears only as an unquoted numeric key in the deployment-mode hardcoded flag map. **`4055864154`** appears only in the remote-allowed-keys `Set` (`["3602629573","3436441689","919579692","1942337209","4055864154","706068684","3372259263","570403704"]`) and is never read by the main process - not templated.

#### Removed in v1.46388.2

| Flag ID | Was | Notes |
|---------|-----|-------|
| `1032963206` | CliGovernor `throttleEnabled` (v1.26832.0) | Gone with the governor throttle path. **Dropped from the template.** |
| `1315974108` | `chillingSlothSshWorktreeLocation` async merger override (v1.37937.0) | Feature went static-only (`Ixn()`: supported unless managed `workspace.allowedFolders` is set). **Dropped.** |
| `1598976391` | `proactiveSkillSuggestEnabled` | Gone. **Dropped.** |
| `1915174500` | Store-consulted only in v1.40609.0 (never templated) | Gone again; no template change |
| `2039376689` | CliGovernor `pressureEvictionEnabled` (v1.26832.0) | Gone. **Dropped.** |
| `2724639973` | Session governor `evictionEnabled` | Gone. **Dropped.** |
| `3246569822` | `canSaveSkill` | Gone. **Dropped.** |
| `3326082604` | Window born-hidden watchdog kill-switch (v1.32352.1) | Gone. **Dropped.** |
| `3431784271` | Plugin backfill `pruneUnresolvablePlugins` | Gone (the backfill module is now gated by `4039294468`). **Dropped.** |
| `3516166472` | `epitaxyMcpApps` async merger override | Feature is now a plain static `CB` (always supported); the flag literal is gone. **Dropped.** |
| `326791966`, `3089387226` | 3p-defaults-map-only | Gone from the hardcoded defaults map; were never templated |

Template 225 -> 291 (`CATALOG_EXPECTED` bumped): -12 removed (9 vanished in v1.46388.2 + the 3 that had already vanished in v1.40609.0, see below), +25 store-consulted IDs that arrived in v1.40609.0 and were never catalogued, +53 new store-consulted in v1.46388.2.

**Feature (registry/schema) changes in v1.46388.2:** **added 7** - `codeSessionKeepAwake` (`lB()?CB:{status:"unavailable"}`, flag `1781903805` default ON, no platform gate - works on Linux), `computerUseComplianceGate` (static `CB`, always supported), `popoutTitleBarOverlay` (`SSn()`: `{status:"unsupported",reason:"Pop-out title bar overlay is not available under Wayland"}` when `--ozone-platform=wayland` or the session is detected as Wayland, else supported - the only new entry with a Linux-relevant gate, and it is honest), `multiAccount` (flag `96101707` + the `disableMultiAccount` managed key), `sessionMentions` (static `CB`), `sideSessions` (static `{status:"unavailable"}` + merger override on flag `2371478310`) and `wslForkSession` (static `{status:"unavailable"}` + merger override `kB(_bn)` on flag `3724674924`; Windows-only). **Removed 0.** `epitaxyMcpApps` and `chillingSlothSshWorktreeLocation` left the merger for the static registry (see Overview item 2). Static registry 64 -> 71 entries; Zod schema (`N$e`, symbol `xh`) 65 -> 72 keys, still a non-strict `.partial()` object. Merger override object stays at 13 keys (2 swapped). Gate reshuffles: none beyond the two merger-to-static moves; the beta-maturity list `fbn` still holds the single entry `surfaceTogglesPreview`.

**enable_local_agent_mode in v1.46388.2:** all anchors verified present with exactly one match across the staged bundle - Patch 1's darwin/win32 gate resolves to the quietPenguin inner `function pSn(){return process.platform!=="darwin"&&process.platform!=="win32"?{status:"unavailable"}:{status:"supported"}}` (the registry still consumes it as `quietPenguin:SB(pSn)`, so it is dev-build-only and Patch 3 delivers quietPenguin in packaged builds), Patch 1b's `case"darwin":case"linux":return"unix"` mapper + `.files[pbn("linux")][e]` index both present, Patch 3's merger pattern matches only `return{...OB(),...m}}`, Patch 3n's `resolveSshControllerForMcp(e){if(e)return h.getRemoteServerController(e)}` is still gate-free (flag `1496676413` absent from the bundle, as since v1.18286.0), Patch 4's `quietPenguinEnabled:!1,louderPenguinEnabled:!1` matches once, and the `["anthropic-client-os-platform",...platform]` header guard is present. All 6 Patch 3 override keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`) are present in the 72-key Zod schema; 5 are in the static registry and `louderPenguin` is async-only (`hSn()`: darwin/win32 + flag `4116586025`), as always. `computerUse` is still `gSn()` -> `QR()` = `ZR.has(process.platform)` over a `Set(["darwin","win32"])` - the Set-based gate `fix_computer_use_linux.nim` rewrites. CU chicago family intact (`2486083521` hoisted as `_hn`, chicago config `1291166712` as `ez`, macOS floor `1346958739` as `vhn`, win32 sub-gate `40173473`); buddy `2358734848` present (hoisted `Q`, read via `.aD(Q)` + `.lD(Q)`). No patch edit needed.

#### New Flags in v1.40609.0

This release was published by the auto-release path and never audited by hand; the diff below is against v1.37937.0, reconstructed from the retained `tmp/app.asar.contents-1.40609.0` extract. 28 IDs appeared; **25 are store-consulted** (now templated), `3927880029` is 3p-defaults-map-only (`vw({value:3})`), `4055864154` is remote-allowed-keys-set-only, and `1915174500` was store-consulted for this one release and vanished again in v1.46388.2.

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `49458538` | boolean (`.aD`, hoisted `Mt`) + observed (`yS`) | Folder-access request UI mode - card tier (`733405693` adds classifier; dialog when off). **Replaces `1421481645`** | No |
| `206750215` | boolean (`.aD`, hoisted `jt`) | Connected-folder containment error detail suppressor - ON drops the path hints from the "not inside a folder connected to Cowork" refusals | No |
| `541746109` | boolean (`wS`, inverted) | `[my-access]` fetch-failure fallback kill-switch | No |
| `607406988` | boolean (`.aD`) | `isBoundedConnectBudgetKillswitchOn` - its own single-export module | No |
| `642265585` | boolean (`wS`) | `replyRedeliveryDisabled` - held-reply redelivery kill-switch in the remote-tools request path | No |
| `733405693` | boolean (`.aD`, hoisted `Nt`) + observed (`yS`) | Folder-access request UI mode - classifier tier on top of the `49458538` card | No |
| `822923030` | boolean (`.aD`, inverted) | SSH reattach-rounds ledger kill-switch, read next to the `3093186863` reattach kill-switch | No |
| `1263782781` | value (`.nD(id,null)`, hoisted `ge`) | Git operation timeout config - `bash`/`stage`/`commit` `default_ms`/`max_ms` | No |
| `1340622498` | boolean (`.aD`) | `isReconnectTimingKillswitchOn` - its own single-export module | No |
| `1695017395` | boolean (`.aD`) | Plugin sync module gate - `installed_plugins.json` watcher + host failure backoff (siblings `2906430762`/`2755789005`) | No |
| `1836754949` | boolean (`.aD`/`wS`) | Scheduled-task run report on completion + dispatch prompt-hash stash | No |
| `2062156710` | boolean (`.aD`) | SSH lean-reconnect force-on (`CLAUDE_DESKTOP_SSH_LEAN_RECONNECT` env is the manual switch) | No |
| `2294160313` | value w/ default ON (`.nD(id,!0)`) | Plugin sync module gate, sibling of `3183093548` scan-hidden stubs | No |
| `2576868839` | boolean (`.aD`) | `isSignalWakeKillswitchOn` - its own single-export module | No |
| `2605355193` | boolean w/ default ON (`.oD`) | Plugin hot-reload for running sessions (`reloadPluginsForRunningSessions`) | No |
| `2685067074` | listener latch (`Q8t(id,pref)`) | Latches the `earlyWindowShowLatched` preference (boot placeholder / early window show from the next launch); same latch helper as `1072565585` used to | No |
| `2719700143` | boolean w/ default ON (`TS`) | Pop-out pane claimant arbitration between two visible native views | No |
| `2833632524` | boolean (`.aD`) | `keptInputRecoverySwitchedOff` - kill-switch for kept-input recovery on dying sessions | No |
| `2857785401` | boolean (`.aD`) | `waitingInputPersistSwitchedOff` - kill-switch for persisting waiting session input | No |
| `2906430762` | boolean (`.aD`) | Plugin sync module gate, sibling of `1695017395`/`2755789005` | No |
| `3046702961` | boolean w/ default ON (`TS`) + observed (`yS`) | App-menu Code entries when the Code surface is enabled; a flip rebuilds the menu | No |
| `3142047527` | observed (`yS`) | App-menu rebuild observer | No |
| `3163246478` | boolean (`wS`) | Bridge WebSocket mid-call pong-grace kill-switch | No |
| `3491600236` | boolean (`wS`) | Bridge WebSocket network-redial watch kill-switch | No |
| `3728132896` | boolean (`wS`) + observed (`yS`) | `[artifactPopup]` artifact pop-up windows gate - a flip to OFF closes open pop-ups | No |

#### Removed in v1.40609.0

| Flag ID | Was | Notes |
|---------|-----|-------|
| `1030142136` | Extension-blocklist recheck on org switch (v1.37937.0) | Gone. **Dropped from the template** (in the v1.46388.2 refresh). |
| `1072565585` | `newChatPageLaunchGate` latch (v1.28929.0) | Gone. **Dropped.** |
| `1421481645` | Folder-access request UI mode card vs dialog (v1.37937.0) | **Replaced by the `49458538`/`733405693` pair.** Dropped. |

**Feature (registry/schema) changes in v1.40609.0:** added `spawnTaskInFlightIds` (static `tB`, always supported), `rubberDuck` (`ysn(){return eB(()=>({status:"unavailable"}))}` - dev-gated and hardcoded unavailable) and `popoutZoom` (static `tB`); removed `builtinMcpPresets`. Static registry 62 -> 64 entries; Zod schema 63 -> 65 keys. Merger unchanged at 13 overrides. The managed-settings deployment-key schema also grew 117 -> 120 keys (`disableConfigDeprecationWarnings`, `relaunchEnforcementHours`, `sshHostAllowlist`), catalogued in `js/extra_settings_main.js` with the v1.46388.2 refresh (120 -> 143 there).

#### New Flags in v1.37937.0

30 new IDs appear; **23 are store-consulted** (templated in `js/growthbook_overrides.js`) and 7 are 3p-defaults-map-only (see below).

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `98041341` | boolean (`.Gx`) | SSH module gate exported alongside the transport selector - sibling of `816856638`/`291584251`/`3946462706` | No |
| `108465228` | boolean (`.Gx`) | Folder-grant post-grant index/upload path - sibling gate of `144158705` (`I=!N&&Gx("108465228")`) | No |
| `133902057` | boolean (`Xw`/`.Gx`) | CCD sessions API v2 - routes `POST /v1/code/sessions` instead of `/v1/sessions` and selects the `v2` transcript-summary payload | No |
| `581786799` | boolean (`.Gx`) | SSH transcript-sync kill-switch - ON drops `appendFromRemote`, the `waitForSshConnected` preload and the post-reconnect resync (module that owns `SshHostUnreachableError`) | No |
| `717163759` | boolean (`.Gx`) | `isKeepLiveRemoteKillswitchOn` - its own single-export module | No |
| `743194442` | boolean (`Xw`) | Google auth deep-link - ON keeps ASWebAuth instead of handling `/login/app-google-auth` as the registered `claude://` protocol client | No |
| `769234850` | boolean (`.Gx`) | Transcript append-via-shell kill-switch - ON forces the buffered-cut path for SSH sessions | No |
| `976614668` | boolean (`.Gx`) | Remote-control-at-startup feature gate (`feature_gate_off`); pairs with the `2229805612` default | No |
| `1030142136` | boolean (dynamic `isFeatureEnabled` import) | Extension-blocklist recheck when the active org changes (`hasOrgPolicyBackend` path) | No |
| `1111144847` | boolean w/ default ON (`Zw(id,!0)`) | `browser_batch` tool enable ("browser_batch is currently disabled; call the tools one at a time.") | No |
| `1265511872` | boolean (`.Gx`, hoisted const `F`) | macOS cloud-placeholder (dataless-file) handling in the connected-folders reader | No |
| `1294982044` | keyed config value (`nT(id,key,dflt,zodType)`) + listener (`Hw`) | Tray poll config - `pollRequiresTrayOpenWithinHours` | No |
| `1315974108` | boolean (`Xw`, via `q2t()`) | **`chillingSlothSshWorktreeLocation`** - the new async merger override | No |
| `1421481645` | boolean (`.Gx`, hoisted const `At`) + observed (`Uw`) | Folder-access request UI mode - `card` vs `dialog` (paired with `2745857735`) | No |
| `1825995196` | boolean (`.Gx`) | SSH background-readopt candidates kill-switch | No |
| `2004571505` | boolean w/ default ON (`Zw(id,!0)`) | LocalMcpServerManager `closeServerByName` path gate | No |
| `2529235968` | boolean (`.Gx`) | `shadowRemoteServers` - shadow remote plugin-MCP servers with local ones in the session environment | No |
| `2464731750` | boolean (`Xw`) + observed (`Uw`) | Browser-pane `request_access` tool; a flip triggers `reloadRemoteToolsDevice("browser_pane...")`, registered alongside `1291166712`/`36693946`/`40173473` | No |
| `2848557028` | boolean (`.Gx`, hoisted const `jt`) | Delete-permission-requests tool for a session's connected folders | No |
| `2938421209` | value (`Yw(id,dflt)`) | Updater staged-update tick interval | No |
| `3920548810` | boolean (`.Gx`) | Hosted-Chrome profile availability gate (`gate_off` / `no_chrome`) | No |
| `4156472024` | boolean (`.Gx`, hoisted const `qn`) | Folder-access plainly-visible-path requirement suppressor (`Jn(){return Gn()&&!Gx(qn)}`) | No |
| `4217215889` | boolean (`Xw`) + listener (`Hw`) | OS entry points gate - the Dock / jump-list "continue last session" entries | No |

**3p-defaults-map-only (NOT templated):** `326791966`, `505512513`, `1294710626`, `2129861473`, `3089387226`, `3559681707` (seeded `EO("off")`), `4272200640`. Each appears exactly once, as an unquoted numeric key in the deployment-mode hardcoded flag map, and is never read by the main process - consistent with the other defaults-map-only IDs.

**Sweep caveat:** a raw digit sweep also surfaces `120000`, which is a git status-porcelain mode string, not a flag.

#### Removed in v1.37937.0

| Flag ID | Was | Notes |
|---------|-----|-------|
| `3673327456` | Cowork VM memory `sizedToHost` (new in v1.32352.1) | Gone, and so is the whole mechanism: `sizedToHost`, the host-RAM tier table `{le4/8/16/gt16:{maxGB,baselineGB,minGB}}` and its `B7t`/`V7t`/`H7t` helpers are all absent. The `vmMemoryGB` and `vmCpuCount` preferences survive. **Dropped from the template.** |

Template 203 -> 225 (`CATALOG_EXPECTED` bumped): -1 removed (`3673327456`), +23 new store-consulted.

**Feature (registry/schema) changes in v1.37937.0:** **added 4** - `chillingSlothSshWorktreeLocation` (static `G4t()`, async merger override `M3t()` gated by flag `1315974108`), `sessionFolderFileAccess` (static `lB`, always supported, no flag and no platform gate - works on Linux as-is), `spawnTaskPendingPop` (static `lB`, same), and `violinBowHomeSettings` (static `{status:"unavailable"}`, async `M3t(){return{status:"unavailable"}}` - hardcoded off everywhere, like `violinBow`). **Removed 1** - `parkaMeetings`, which is gone from the registry, the Zod schema and the whole bundle; it was `sR((()=>process.platform==="darwin"&&JA().major>=13?cR:{status:"unsupported",...}))`, i.e. dev-gated *and* macOS-13+, so it was already inert on Linux. Static registry 59 -> 62 entries; Zod schema (`dqe`) 60 -> 63 keys, still a non-strict `.partial()` object. Merger override object 10 -> 13 keys. Two gate reshuffles worth noting: **`bootstrapConfig` left the production gate** (now plain `bootstrapConfig:lB`) and **`surfaceTogglesPreview` entered it** (`cB((()=>lB))`); the beta-maturity list `f2t` still holds the single entry `surfaceTogglesPreview`.

**enable_local_agent_mode in v1.37937.0:** all anchors verified present with exactly one match across the staged bundle - Patch 1's darwin/win32 gate resolves to the quietPenguin inner ``function h3t(){return process.platform!==`darwin`&&process.platform!==`win32`?{status:`unavailable`}:{status:`supported`}}``, Patch 3's merger pattern matches only `return{...fB(),...p}}`, and Patch 4's `quietPenguinEnabled:!1,louderPenguinEnabled:!1` matches once. All 6 Patch 3 override keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`) are present in the new registry (`louderPenguin` async-only, as always) and in the 63-key Zod schema. CU chicago family intact (`2486083521`, `1291166712`, macOS floor `1346958739`); buddy `2358734848` present. No patch edit needed.

#### New Flags in v1.34493.1

13 of the 14 newly-appearing IDs are store-consulted (templated in `js/growthbook_overrides.js`); `2722545484` is not (see below).

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `36693946` | observed (`GS`/observeFeatureGate) | Computer Use gate-reconcile listener - registered next to `4293378213`, `1291166712` and `40173473`; a flip triggers `reloadRemoteToolsDevice("cu_gate_reconcile")`. The literal appears exactly once, so its value consumer is renderer/CLI-side | No |
| `40173473` | boolean (`XS`) | Computer Use win32 sub-gate: `cGt(){return process.platform!=="win32"||XS("40173473")}` - inert on Linux (short-circuits true) | No |
| `657187776` | boolean (`.Sb`) | Transcript-lease `isDisabled` - turns off the CCD disk-transcript lease/claim loop | No |
| `816856638` | boolean (`.Sb`) | `isDaemonUpgradeDeferralDisabled` - SSH daemon upgrade-deferral kill-switch (same module as the SSH transport selector `291584251`/`3946462706`) | No |
| `885442848` | boolean (`XS`) + listener (`GS`) | Hosted-Chrome-bridge `first_party` mode - selects the 1p bridge when hybrid detection is off; a change re-registers the bridge tool list | No |
| `1710585411` | boolean (`XS`, inverted) | Office-bridge trigger-context suppression: ON drops `triggerId`/`orgUuid`/`accountUuid` from the bridge request | No |
| `1904135164` | boolean w/ default ON (`.Cb(id,!0)`) | Plugin download `moveExistingAside` | No |
| `2048589233` | boolean w/ default ON (`.Cb(id,!0)`) | `thinkingSummaryOnDemand` in the CCD gated-SDK snapshot; also appended to the snapshot-staleness observe list, which is now `[1412563253,162211072,3531779070,2048589233,1477483922]` | No |
| `2806360886` | boolean (`.Sb`, hoisted const) | Folder-access request kill-switch - ON disables the remembered/dialog folder-grant path ("Folder access requests were disabled...") | No |
| `2864556627` | boolean (`XS`, via `mU()`) | Artifact host-tools capability - advertises the `host-tools` hostcap and authorizes host-tool calls from the artifact pane | No |
| `3093186863` | boolean (`.Sb`) | SSH reattach kill-switch - ON forces reattach off regardless of `CLAUDE_DESKTOP_SSH_REATTACH` | No |
| `3183093548` | value w/ default ON (`.yb(id,!0)`) | Plugin scan-hidden upload stubs gate (`reconcileScanHiddenUploadStubs` / `recordScanHiddenStub`) | No |
| `4114957886` | boolean (`.Sb`) | SSH reattach default when `CLAUDE_DESKTOP_SSH_REATTACH` is unset (paired with the `3093186863` kill-switch) | No |
| `2722545484` | 3p defaults-map only | Seeded ON when `claudeInChromeEnabled` in the deployment-mode hardcoded flag map; never read by the main process. **Not templated**, consistent with the other defaults-map-only IDs | No |

#### Removed in v1.34493.1

| Flag ID | Was | Notes |
|---------|-----|-------|
| `235864698` | Boot-window disable latch (`PI("235864698","mainViewBootWindowDisabled")`, new in v1.32352.1) | Gone from the bundle; the `mainViewBootWindowDisabled` preference reader survives but nothing latches it any more. **Dropped from the template.** |
| `1420323440` | 3p defaults-map-only value flag (`TE({sidebar:"combined",coworkDefaultOn:!0})`) | Gone from the hardcoded defaults map. Was never templated (defaults-map-only), so no template change |

Template 191 -> 203 (`CATALOG_EXPECTED` bumped): -1 removed (`235864698`), +13 new store-consulted.

**Feature (registry/schema) changes in v1.34493.1:** added `violinBow` (static `{status:"unavailable"}` + async merger override `dR(UYt)` where `UYt(){return!1}` - hardcoded off, no flag, unavailable everywhere) and `coworkThinkingInSend` (static always-supported `cR`, no flag, no platform gate - works on Linux as-is). Nothing removed. Static registry 57 -> 59 entries; Zod schema 58 -> 60 keys, still a non-strict `.partial()` object. Merger override object 9 -> 10 keys. The beta-maturity list shrank to a single entry (`NYt=[`surfaceTogglesPreview`]`).

**Correction to the v1.32885.1 notes:** `bootPlaceholder` was NOT removed in v1.32885.1 - it is still a static registry entry and a Zod schema key in both v1.32885.1 and v1.34493.1 (`bootPlaceholder:{status:"unsupported",reason:"Boot placeholder not built in",unsupportedCode:"unknown"}`). The "58 keys" figure for v1.32885.1 is correct; the "-1 `bootPlaceholder`" claim is not.

**enable_local_agent_mode in v1.34493.1:** all 7 anchors verified present, each with exactly one match across the staged bundle (Patch 1 darwin/win32 gate = quietPenguin inner `iZt` only; Patch 3's merger pattern matches only ``return{...uR(),...l}},``; Patch 1b's `case`darwin`:case`linux`:return`unix`` mapper + `.files[PYt(`linux`)][arch]` index both present; Patch 3n `resolveSshControllerForMcp(e){if(e)return l.getRemoteServerController(e)}` still gate-free; Patch 4 `quietPenguinEnabled:!1,louderPenguinEnabled:!1` 1 match; the header guard `[`anthropic-client-os-platform`,i.default.platform]` present). All 6 Patch 3 override keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`) are present in the new registry (louderPenguin async-only) and the 60-key Zod schema. CU chicago family intact (`2486083521` hoisted as `YWt`, chicago config `1291166712` as `GI`, macOS floor `1346958739`); buddy `2358734848` present. No patch edit needed.


#### New Flags in v1.32885.1

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `751369921` | listener latch (`PI(id,pref,cb)`) | Hybrid account detection at startup - latches into the `hybridDetectLatched` preference. **Rename of `3001783682`** (identical call site and pref; not a new feature) | No |
| `1477483922` | observed (`.Oy` observeFeatureGate) | CCD gated-SDK-snapshot staleness gate: sits in the session manager's staleness list `qt=[1412563253,162211072,3531779070,1477483922]` - a gate flip marks every session's `gatedSdkSnapshot` stale (`[CCD] GrowthBook %s changed - marked gatedSdkSnapshot stale`). The snapshot gained a `chipLevel` field this release (session level-selector chip catalog: `{id,label,glyph,description,hint,entryMode}`); the flag literal appears exactly once, so its value consumer is CLI/server-side | No |
| `2099281725` | boolean (`.Ey`) | `ssh-launch-preconnect` - SSH host preconnect with per-host failure backoff (electron-store of hosts with `consecutiveFailures`/`lastAttemptAt`) | No |

#### Removed in v1.32885.1

`3001783682` only - renamed to `751369921` (same hybrid-detect latch call site; not a feature loss). All other previously templated store-consulted flag IDs are still present, including the 16 3p-defaults-map-only unquoted-key IDs. Template 189 -> 191 (`CATALOG_EXPECTED` bumped).

**Feature (registry/schema) changes in v1.32885.1:** added `coworkSeededSummon` - static always-supported (`coworkSeededSummon:LH`, no flag, no platform gate; works on Linux as-is); removed `bootPlaceholder` (the v1.30096.1 hardcoded-unsupported stub is gone from the capability map). Zod schema 57 -> 58 keys, still a non-strict `.partial()` object. Merger unchanged at 9 overrides.

**enable_local_agent_mode in v1.32885.1:** all 7 anchors verified present, each with exactly one match (Patch 1 darwin/win32 gate = quietPenguin inner `W2t` only; Patch 3's merger pattern matches only `return{...RH(),...c}}` in the whole staged bundle). All 6 Patch 3 override keys are present in the new registry (louderPenguin async-only) and the 58-key Zod schema. CU chicago family intact (`2486083521` hoisted as `dZt`, chicago config `1291166712` as `SV`, macOS floor `1346958739` as `fZt`); buddy `2358734848` present. No patch edit needed.

#### New Flags in v1.32352.1

All 21 are store-consulted (templated in js/growthbook_overrides.js unless noted).

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `235864698` | listener latch (`oWt(id,pref)`) | Latches into the `mainViewBootWindowDisabled` preference - disables the boot placeholder window from the next launch (same latch helper pattern as `1072565585`) | No |
| `291584251` | boolean | SSH transport kill-switch: ON forces the ssh2 library (never OpenSSH), overriding `CLAUDE_DESKTOP_SSH_TRANSPORT` | No |
| `732695530` | boolean | `[remote-tools-device]` gate (module with the auth-failure classification set: `no_credential`/`user_mismatch`/`upstream_401`...) | No |
| `919579692` | boolean | `[PreviewOriginPolicy]` disable - `GJ(){return!PE()\|\|KE(id)}`: ON (or features not yet loaded) skips the credentialed-nav origin-policy check for launch preview (`launchPreviewAllowedOrigins`) | No |
| `1183214304` | boolean (hoisted const `Kdr`) | `[rc-serve]` renderer heap-report gate (heapUsedKb/heapTotalKb/heapLimitKb/blinkAllocatedKb over IPC from claude.ai frames); trio with `3764441751`/`1410651677` | No |
| `1278239935` | boolean | Browser-tools mouse-press guard kill-switch (`isKillSwitchEnabled` in `setMousePressGuard`, frame-chain resolution + subframe origin grants) | No |
| `1310358601` | boolean | `[device-registry]` server-time sampling gate (clock-skew HEAD probe against the API host, 3s timeout) | No |
| `1410651677` | value (`GE(id,null)`) | `[rc-serve]` config object - invalid keys warned and defaulted (`[rc-serve] Ignoring invalid config keys`) | No |
| `1743527783` | boolean | Session quit-interrupt resume `gateEnabled` - `interruptedByQuitAt` handling with `unattended`/`hasPendingUserInput`/`crashLoopParked` inputs | No |
| `1754160972` | value (`.Qv(id,dflt)`) | Worktree checkout-mode config (`mode:da(...)` feeding worktreePath/fullCheckoutPromise/postCheckoutPromise/overlayPromise) | No |
| `2214981414` | boolean | `[device-registry]` sibling gate of `1310358601` (both read via try/catch wrappers) | No |
| `2216766246` | value (`GE(id,0)`) | Remote-tools-device interval ms (clamped, 0 = off) | No |
| `2220415149` | boolean | `seedStableDeviceIdIntoSession` - seeds the stable device id into the session's Claude config dir (`[deviceId] Seeded stable device id into session`) | No |
| `2654621331` | listener (value) | `[EventLogging]` telemetry flush-interval ms (clamped, logged on change) | No |
| `3018088575` | boolean, default ON (`$ct(id,!0)`) | Local MCP server manager gate (module exporting shutdownAllMcpServers/shutdownMcpServer); read via the NEW `isFeatureEnabledWithDefault` | No |
| `3326082604` | boolean | Window born-hidden watchdog kill-switch (`killSwitchOn` in the born_hidden telemetry snapshot: window_visible/window_focused/bootWindowOpen/screenLocked) | No |
| `3640318556` | boolean | Remote-tools bridge WebSocket URL shape: device-level `${base}/devices/{org}_{account}/bridge` vs per-session `.../{session}/bridge` | No |
| `3673327456` | boolean | Cowork VM memory `sizedToHost` - host-RAM-tiered VM memory sizing table (maxGB/baselineGB/minGB; `vmMemoryGB` preference still wins) | No |
| `3764441751` | boolean (hoisted const `qdr`) | `[rc-serve]` second gate (trio with `1183214304`/`1410651677`) | No |
| `3946462706` | boolean | SSH transport default-to-OpenSSH rollout: consulted when `CLAUDE_DESKTOP_SSH_TRANSPORT` is neither `openssh` nor `ssh2` (and `291584251` is off) | No |
| `3961433847` | boolean | Local MCP server manager second gate (same module as `3018088575`, default OFF) | No |

#### Removed in v1.32352.1

None. All 168 previously templated store-consulted flag IDs are still present. **Sweep caveat that produced false removals this release:** the minifier now emits large numeric object keys UNQUOTED (`2973881027:DO(...)`; v1.30096.1 quoted keys >= 2^31), so a quoted-literal-only diff reports the 16 3p-deployment-defaults-map-only IDs (`2369776764`, `2431502897`, `2547348043`, `2688060585`, `2895944283`, `2973881027`, `3007887412`, `3070110303`, `3150971238`, `3269331205`, `3353525254`, `3356268835`, `3368286709`, `3671534883`, `4085357330`, `4108768567`) as removed. They are all still there as unquoted keys.

**Feature (registry/schema) changes in v1.32352.1:** added `sessionPrOwnership` - static `{status:"unavailable"}` + async merger override sharing `ccdGitEngine`'s destructured slot (both gated by flag `959099749` via `YB(jB)`). Merger override object 8 -> 9 keys; Zod schema 56 -> 57 keys, still a non-strict `.partial()` object. Nothing removed.

**enable_local_agent_mode in v1.32352.1:** all 7 anchors verified present, each with exactly one match (Patch 1 darwin/win32 gate = quietPenguin inner `r9t` only; Patch 3's merger pattern matches only `return{...JB(),...c}},` in the whole staged bundle). All 6 Patch 3 override keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`) are present in the new registry (louderPenguin async-only) and the 57-key Zod schema. No patch edit needed.

#### New Flags in v1.30096.1

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `1942337209` | boolean (hoisted behind `function un(){return t.Qu("1942337209")}`) | Local MCP client protocol version-negotiation kill-switch. `LocalMcpServerManager` builds its `Client` with `...(transport is not in-process && !un()) ? {versionNegotiation:{mode:"auto",probe:{timeoutMs:500}}} : {}` — flag ON **drops** the auto version probe. | No — templated |
| `3671534883` | boolean, seeded `false` | Entry in the 3p/deployment-mode hardcoded flag-defaults map (`tut()`: `"3671534883":Dk(!1)`). It appears exactly once in the whole bundle and is never read by the main process, so its consumer is renderer/server-side. **Not templated**, consistent with the other defaults-map-only IDs (`2369776764`, `2431502897`, `2547348043`, `2688060585`, `2895944283`, `2973881027`, `3007887412`, `3070110303`, `3150971238`, `3269331205`, `3353525254`, `3356268835`, `3368286709`, `4085357330`, `4108768567`). | No |

#### Removed in v1.30096.1

None. All 167 previously catalogued store-consulted flag IDs are still present in the bundle.

**Feature (registry/schema) changes in v1.30096.1:** added `bootPlaceholder` — a static entry hardcoded to `{status:"unsupported", reason:"Boot placeholder not built in", unsupportedCode:"unknown"}`, with no flag and no platform gate, so it is inert on every platform. Zod schema 55 -> 56 keys, still a non-strict `.partial()` object. Nothing removed. Merger unchanged at 8 overrides.

**enable_local_agent_mode in v1.30096.1:** applied clean with no pattern fix (all 7 anchors matched on the first try). The only edit was **dropping the `chillingSlothPool` key from the Patch 3 merger override string** — the feature left the registry and the Zod schema in v1.28929.0, so the key was a no-op riding on the non-strict schema. Patch 3 now injects 6 keys (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `ccdPlugins`, `computerUse`), all six of which are present in both the new registry and the new schema. Flag `1992087837` still exists as the CC worktree warm-pool gate and stays templated.

#### New Flags in v1.28929.0

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `1072565585` | listener + boolean | `newChatPageLaunchGate` - latches the `launchSignedInChatOnNewChatPage` preference (applies from the next launch) | No |
| `1346958739` | value flag (`Kt(id,"major"/"minor",...)`) | Chicago (Computer Use) macOS version floor config - defaults major 26 / minor 9999 | No |
| `3001783682` | boolean | "hybrid" account detection at startup - boot-hold vs idle while awaiting sign-in (`[hybrid] detection installed`) | No |
| `3424551112` | boolean | Merges autoMode permission rule sets (`environment`/`soft_deny`/`allow`) into session options for non-chat, non-hostLoop sessions | No |
| `3448679706` | boolean | Session-config enable gate read next to the `3045399524` `{enabled,prompt,alwaysLoad}` parse - **replaces `130970054`** (same call site, new ID) | No |
| `3547093683` | value flag (`Gt(id,5)`) | Remote-tools JIT poll interval in minutes (default 5, 0 = off) | No |
| `721728391` | boolean | `[inferenceRouting]` - inference routing decision via org policy backend (`hasOrgPolicyBackend`) | No |

#### Removed in v1.28929.0

| Flag ID | Was | Notes |
|---------|-----|-------|
| `1129583249` | Branch-switch conflict detection (`wouldBranchSwitchConflict`) | Gone; the conflict path no longer flag-gated |
| `115713051` | Start/stop listener gate (uncatalogued - hoisted const, missed by earlier call-shape greps) | Gone |
| `130970054` | Session-config enable gate | **Renamed to `3448679706`** (identical call site) |
| `1311049725` | `vcs_state_changed` gate (`gateEnabled`) (uncatalogued) | Gone |
| `2349950458` | Scheduled task notifications (`notifyScheduledTaskSubscriberIfNeeded`) | Gone; path unconditional or removed |
| `2678393595` | Git-status implementation switch / repo watcher gate (added v1.26832.0) | Gone - superseded by the `coworkWatchers` feature (merger override reads the scheduled-tasks module's `watchersEnabled()` config callback) |

**Feature (registry/schema) changes in v1.28929.0:** removed `chillingSlothPool` (flag `1992087837` survives as the worktree warm-pool gate), `deterministicCreatePr` (also dropped from the async merger), `chorusIn3p`; added `ccdGitEngine` (static unavailable + async override via flag `959099749`) and `sshAttachmentTransport` (static, always supported). Zod schema 56 -> 55 keys.

**Newly catalogued pre-existing flags (v1.28929.0 template refresh):** 23 genuine store-consulted flags that earlier call-shape extraction missed (most are hoisted module-scope consts, see the reader-shapes note above): `278625510` (MCP-UI capability + skill sources), `371539023`/`922442190`/`2023768496` (transport attestation trio; the last is the documented coworkTrustedDeviceToken gate), `583857784` (transport bridge SDK adapter), `762798616` (CCD auto-update + `check_interval_ticks` value), `879583975` (notification banner/badge map), `1118714395`+`2795595714` (device-companion gates, currently inert), `1284392461` (claude-bridge-ws transport), `1291166712` (chicago_config value flag: `enabled`/`subGates`/`coordMode`/`dispatchTtlMs`/`appScoped` - since v1.26832.0 the CU chicago enable reads `Kt("1291166712","enabled",!1)` behind the `2486083521`-era gate family), `1447478638` (LAM scheduled auto-permission gate w/ `mdmAutoModeDisabled`), `1549258603`/`3705360580` (LAM/CCD OAuth 401 refresh path switches), `1598976391` (proactiveSkillSuggestEnabled), `1648655587` (scheduled-task per-task/global session caps, value), `2016258596` (device-tool artifact gate, documented v1.19367.0), `2768844978` (Cowork VM image delta-apply), `3229517805` (scheduled-task config value, documented v1.5354.0), `3558849738` (Dispatch/Spaces), `3796647113` (stall-sampler), `4074604942` (1p direct MCP pool), `4200321681` (coworkAutoModeAlwaysAllowOverride merger flag, present since v1.26832.0). Also purged 4 stale template entries that were already absent from the v1.26832.0 bundle: `1953041099`, `2438134137`, `2976814254` (launch - feature went static, flag deleted), `3214976288`. Template 145 -> 167 entries (`CATALOG_EXPECTED` fixed - it had been left at 134 since the v1.26832.0 refresh, so the runtime drift diag was firing).

#### New Flags in v1.21459.0

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `1061122496` | boolean | Worktree destroy gate — `worktreeManager.removeWorktree` + `deleteWorktreeBranch` only run when ON | No |
| `1129583249` | boolean | Branch-switch conflict detection (`wouldBranchSwitchConflict`); else falls back to `isWorkingTreeDirty` | No |
| `1480778051` | boolean | `render_rss_bytes` memory-telemetry suppression (ON = skip emission) | No |
| `1924247864` | boolean | Device-registry gate (`Ylt`) for the `device-registry-` map/cache path | No |
| `1953041099` | value flag | Skill description/prompt text override — server-configured `skillDescription`/`skillPrompt` (Zod-validated) | No |
| `2745857735` | boolean | LAM remote folder-access `homeDirectories` + `remoteFileTools` (was documented since v1.12603.0 but only now store-consulted) | No |
| `2961849615` | boolean | Revive CCD sessions after relogin (`reviveCcdSessionsAfterRelogin`) | No |
| `3214976288` | boolean | "morning" prompt/skill `isEnabled` | No |
| `3431784271` | boolean | Plugin backfill prune of unresolvable plugins (`pruneUnresolvablePlugins`) | No |
| `3976799455` | boolean | Away-recap generation (`maybeGenerateAwayRecap`) | No |

**Removed in v1.21459.0:** none.

#### New Flags in v1.20186.1

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `3602629573` | boolean + live listener | JitlessPolicy process kill-switch — listener + value read feed the `ProcessKillSwitchEngaged` path | No |

**Removed in v1.20186.1:** `1295378343` (CLI stream robustness `gapSurviveEnabled`/`stdinOffset` value flag — gone entirely; dropped from the overrides template).

**Merger change in v1.20186.1:** async override object grew 5 -> 6 keys — new `launch` override (`Oae()` = `At("2976814254")||!1`, the claudePreview/launch-server flag; follows server rollout - the former enable_local_agent_mode Patch 3j force was retired 2026-07-13, opt-in via .jsonc growthbookOverrides).

#### New Flags in v1.19367.0

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `1544796833` | value (`Vr(id,key,default,zodInt)`) | Session-concurrency limits config via `M6(key,default)`: `maxConcurrentPerSession` (8), `maxConcurrentTotal` (16), `maxQueuedPerSession` (256), `maxQueuedTotal` (1024), `maxQueuedCharsTotal` (256MB) | No |
| `2016258596` | boolean (constant `otr`) | Device-tool artifact storage/read gate — when OFF, artifact reads emit `artifact_read_gate_off` telemetry and return a gate-off message; also augments the `1947305033` create/update_artifact tool description | No |
| `416245092` | boolean, default ON (`ga(id,!0)`) | GPU crash-streak marker — gates writing a `gpu-crash-streak-marker` state file after repeated GPU process crashes | No |

(`"123456789"` also appears new in the raw numeric diff but is a TUI keypress helper string — number-row key matching — not a flag.)

**Removed in v1.19367.0:** none (broad numeric-string diff OLD vs NEW shows 0 removals).

**New static feature in v1.19367.0:** `coworkScheduledTaskProjects:ul` (always supported, no platform gate, present in the Zod schema; no override needed).

#### New Flags in v1.17282.0

| Flag ID | Role | Patched? |
|---------|------|----------|
| `1197768857` | `spaceMemoryBridge` feature gate — registry entry `rt("1197768857")?Ed:{status:"unavailable"}`, also gates the space-memory MCP tools (`readSpaceMemoryIndex`) | No |
| `1295378343` | `gapSurviveEnabled` — value flag, default OFF (`FE("1295378343",!1)`); spread onto a spawned live-process options object | No |
| `130970054` | `rt("130970054")` read into a prompt/feature enable check (`Ve({enabled:...})`) | No |
| `1569828280` | Binary-asset-fetch gate — `if(!et("1569828280")){...gate_off...skipping binary asset fetch}` | No |
| `2431502897` | Model-policy map entry — `"2431502897":lW("inherit")` in the model/permission policy resolver map | No |
| `3778159589` | Device-stale-relogin — `rt("3778159589")?e():A()` selecting the relogin path (`markDeviceStaleRelogin`) | No |
| `629684104` | Assistant-error-recovery — gates synthesizing a recovery result (`assistantUuid`/`resultUuid`) on an assistant error | No |

#### Removed in v1.17282.0

| Flag ID | Was | Notes |
|---------|-----|-------|
| `1802019210` | Cowork plugin upload migration gate | Gone from the bundle (no `rt()`/`wt()` calls) |
| `1985784543` | `isEnabled` gate spread onto a config object (added v1.13576.0) | Gone from the bundle |
| `3110209724` | (prior gate) | Gone from the bundle |
| `3732274605` | `markTaskComplete` feature gate | Gone — feature removed from registry, merger, Zod schema, and force-ON defaults map |
| `4018578026` | (prior gate) | Gone from the bundle |

### Boolean Flags (wt())

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `162211072` | Prompt suggestions enable | No |
| `286376943` | Plugin skills for system prompt — gates `getPluginSkillsForSystemPrompt` (**new in v1.2278.0**) | No |
| `397125142` | Terminal server — gated: `sessionType==="ccd"&&!isSSH` AND this flag. CCD only, NOT cowork. Upstream **dropped** the old `pj`/`r6e` platform gate, so no patch needed (was `fix_dispatch_linux.nim`, now removed); flag enabled server-side | No |
| `714014285` | CLAUDE_CODE_ENABLE_FINE_GRAINED_TOOL_STREAMING | No |
| `763725229` | Developer menu label/visibility | No |
| `720735283` | Marketplace migration | No |
| `748063099` | VM client retry on pipe close | No |
| `770567414` | VM service routing (direct vs persistent pipe) | No |
| `1412563253` | askUserQuestion preview format ("html") | No |
| `1434290056` | Dispatch code tasks permission mode — bypass-permissions for dispatch sessions (**new in v1.2278.0**) | No |
| `1942781881` | Prompt suggestions in sessions | No |
| `2051942385` | CIC can-use-tool | No |
| `2067027393` | canLaunchCodeSession | No |
| `2216414644` | Remote session control (Dispatch mobile) | No — was bypassed in `fix_dispatch_linux.nim`; **patch removed** (Dispatch is upstream-native on Linux as of v1.17377, live-tested) |
| `2246535838` | Local MCP server prefix (`local:`) | No |
| `2339084909` | VM monitoring fallback (non-heartbeat) | No |
| `2340532315` | Plugin sync on session start | No |
| `2345107588` | GrowthBook cache persistence — persist/seed GrowthBook cache from/into sessions (**new in v1.2278.0**) | No |
| `2349950458` | Scheduled task notifications | No |
| `2392971184` | Replay user messages — adds `--replay-user-messages` to CLI args for session resume; also enables `/remote-control`/`/rc` command in dispatch (**new in v1.2278.0**) | No |
| `2614807392` | Session feature A | No |
| `2725876754` | Org CLI exec policies — gates reading `orgCliExecPolicies` for plugin tool permission checks (**new in v1.2278.0**) | No |
| `2976814254` | Launch server (isAvailable check) | No |
| `3246569822` | canSaveSkill (save reusable skills) | No |
| `3366735351` | Auto-update on ready state | No |
| `2940196192` | coworkArtifacts — persistent HTML artifact storage in cowork sessions | No — force retired 2026-07-13; follows server rollout, opt-in via .jsonc growthbookOverrides |
| `3444158716` | Cowork resources MCP ("visualize" — show_widget tool) | No |
| `1143815894` | hostLoopMode - the agent loop runs in the app process (always on in 3P); shell commands still run inside the local Cowork VM, so it is not a "no VM" mode and still needs the VM probe to pass (verified 4.23118.0) | **No** - must NOT be forced ON; doing so bypasses the cowork service, breaking skills/plugins |
| `yukon_silver_dramatic_shrimp` | claude.ai SPA (remote, not the desktop merger): `canChooseBackend`, lets a 1P user pick per task between cloud Cowork ("This task will run in the cloud", `cse_...` sessions) and the local VM ("on your computer"); local needs `yukonSilver` supported on the desktop (4.23118.0) | No - server rollout |
| `dramatic_shrimp_enabled` | claude.ai account setting that turns cloud Cowork on for the account (4.23118.0) | No - account setting |
| `dramatic_shrimp_force_local` | claude.ai account setting that forces tasks onto the local VM instead of the cloud (4.23118.0) | No - account setting |
| `3558849738` | Dispatch/Spaces feature (RBe constant) | No — was forced ON in `fix_dispatch_linux.nim`; **patch removed** (defaults ON upstream on Linux) |
| `3572572142` | Sessions-bridge init (Dispatch) | No — was forced ON in `fix_dispatch_linux.nim`; **patch removed** (inits natively on Linux) |
| `3691521536` | Stealth updater — nudge updates when no active sessions | No |
| `3723845789` | Additional Cowork tools | No |
| `4116586025` | louderPenguin / Code tab master gate | No (overridden at merger level) |
| `4153934152` | CLAUDE_CODE_SKIP_PRECOMPACT_LOAD | No |
| `4160352601` | VM heartbeat monitoring | No |
| `4201169164` | **Remote orchestrator** (codename "manta") — **removed from GrowthBook** in v1.1.9669; `Hhn()` now returns hardcoded `false` (`Qhn=!1`). Code still exists but is disabled. | No — `fix_dispatch_linux.nim` removed (Dispatch upstream-native) |

#### New Boolean Flags in v1.8089.0

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `245679952` | `suggestSkillsEnabled` default (when no system prompt override) | No |
| `1129419822` | `ENABLE_TOOL_SEARCH='auto'` env var for LAM sessions | No - was forced ON by Patch 3f until 2026-07-11; disabled because it injected a dead ToolSearch tool into every LAM session (nothing deferred at ~79 tools) and confused the model into `Skill({"skill":"ToolSearch"})` errors. Follows server rollout now. |
| `1496676413` | SSH remote MCP/plugin passthrough (`adjustSdkOptions`) **(removed upstream v1.18286.0 - gate went unconditional)** | No - Patch 3n deleted |
| `2049450122` | Session handoff detection (`cse_`/`session_` prefix check) | No |
| `2192324205` | Tool use result formatting/filtering | No |
| `2800354941` | Deterministic sorting of plugins/tools/logs | No |

#### Flags Now in Force-ON Defaults Map (uNi) in v1.8555.2

| Flag ID | Purpose | Notes |
|---------|---------|-------|
| `3246569822` | `canSaveSkill` (save reusable skills) | Was already documented but now in force-ON defaults map |

#### New Non-Boolean Flag in v1.8089.0

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `4274871493` | value | Plugin enabled state fetching (`fetchEnabledState`) | No |

#### New Listener Flag in v1.8089.0

| Flag ID | Purpose |
|---------|---------|
| `180602792` | midnightOwl prototype (quick access overlay feature) |

#### Removed in v1.8089.0

| Flag ID | Was | Notes |
|---------|-----|-------|
| `982691970` | Cowork plugin host ops gate | Completely removed from `wt()` calls |
| `1802019210` | Cowork plugin upload migration | Completely removed from `wt()` calls |
| `2216480658` | VM outputs directory mounting | Completely removed from `wt()` calls |
| `2860753854` | System prompt override | Completely removed from `wt()` calls |
| `3298006781` | MSIX updater gate | Completely removed from `wt()` calls |
| `3858743149` | `maxThinkingTokens` config | Completely removed from `wt()` calls |
| `3885610113` | Model name [1m] suffix | Completely removed from `wt()` calls |
| `4019128077` | Cowork CU `alwaysLoad` | Completely removed from `wt()` calls |

#### Access Pattern Changes in v1.8089.0

| Flag ID | Change | Notes |
|---------|--------|-------|
| `2307090146` | Plugin OAuth storage gate | Still in force-ON defaults map (`uNi`) but no longer in `wt()` direct calls |
| `2345515473` | Sessions-bridge account-change | Still in `Bm()` listener calls |
| `3558849738` | Dispatch/Spaces | Stored as `mpt` constant, read via `wt(mpt)` (still exists) |
| `3572572142` | Sessions-bridge init | Still in `Bm()` listener calls |

#### Notable Feature Changes in v1.8089.0

- `2204227020` also gated Visualize (Imagine) MCP server for CCD sessions (was cowork-only before). **Renamed to `3516166472` in v1.13576** - the old ID no longer appears in the bundle. (`fix_imagine_linux.nim` tracked it until the patch was retired 2026-07-13 in favor of .jsonc overrides.)
- New `floatingPenguinEnabled` preference (not yet a feature flag in registry - config-only)
- New `midnightOwl` prototype (dev toggle + GrowthBook flag `180602792`)

#### New Boolean Flags in v1.13576.0

(Delta measured vs the v1.12603.0 baseline bundle; `1703762832` was already added in v1.12603.1, so net-new in v1.13576.0 is `1985784543` + `3646818354`.)

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `1985784543` | An `isEnabled` gate spread onto a config object: `e?{...e,isEnabled:()=>Ct("1985784543")}:null`. No platform gate. | No |
| `3646818354` | `shouldKillOnIdlePause()` returns `!Ct("3646818354")` - when ON, the session is NOT killed on idle pause. No platform gate. | No |

#### New Boolean Flags in v1.12603.1

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `1703762832` | `onModelRefusalFallback` retry - when ON, a refusal response with `direction:"retry"` in `AgentModeSessionManager` triggers a fallback handler (sets `session.overrideLabel` + initiates retry). No platform gate, purely server-side rollout. | No |

#### New Boolean Flags in v1.12603.0

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `2115990222` | `artifactsPane` feature gate - NEW static registry feature `artifactsPane:DPt()` where `function DPt(){return dt("2115990222")?{status:"supported"}:{status:"unavailable"}}`. No platform gate, purely GrowthBook-rolled-out. First key in the registry object. | No |
| `2745857735` | LAM remote folder-access requests - when ON, dispatch/LAM sessions get an extra tool ("Ask the user to grant this session access to a folder on this device that is not currently connected"), telemetry event `lam_remote_request_folder_access`; when OFF the handler returns "Folder access requests are not enabled on this device." Also changes trusted-folder enumeration: `dt("2745857735")?[]:Object.values(i).flat()` (flag ON narrows the default trusted-folder set to per-session entries) | No |
| `884132720` | OAuth scope passthrough - forwards the OAuth token scope into the CLI session env build: `oauthScope:dt("884132720")?t.scope:void 0` inside `ZWr({oauthToken,...})` | No |

#### New Value Flag in v1.12603.0

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `3932491586` | `LC()` value, default `!1` | VM optional mounts - marks user-selected folder mounts as `optional:LC("3932491586",!1)===!0` in the cowork VM mount table; present as force-OFF (`qdr`) in the `Vdr` defaults map. `LC(A,e)` is a NEW reader: `function LC(A,e){const t=gf[A];return LAA(A,t),t===void 0?e:t.value}` | No |

**Removed in v1.12603.0:** none (0 flag IDs removed; broad numeric-string diff OLD vs NEW confirmed only the 4 additions above).

#### New Boolean Flags in v1.11847.5

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `3516166472` | `epitaxyMcpApps` async gate - MCP apps inside epitaxy (SSH remote) sessions; merger helper `zQt()` = `await e4A(5e3)` (5s delay) + `await ctt()` prereq + this flag | No |
| `1997559319` | `onUserDialog` broker - enables `supportedDialogKinds:["refusal_fallback_prompt"]` permission-dialog path | No |
| `2724639973` | Session governor `evictionEnabled` - memory-pressure-based session eviction | No |
| `3807767338` | `seedPolicyLimitsIntoSession` / `refreshPolicyLimitsPersist` - org policy-limit persistence | No |

**New static features in v1.11847.5** (see version history row): `coworkRemoteSessionSpaces` (always supported), `coworkBranchSession` (always supported), `epitaxyMcpApps` (static unavailable + async override via `3516166472`). None platform-gated; `enable_local_agent_mode.nim` override list unchanged. (Precise add/remove flag delta is not fully reliable - the only local prior bundle is patched - so this table lists the 4 flags verified genuinely new this release rather than a raw set diff.)

#### New Boolean Flags in v1.8555.2

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `434204418` | MCP non-blocking connection | No |

#### New Listener Flags in v1.8555.2

| Flag ID | Purpose |
|---------|---------|
| `4150329283` | Cloud sync drive |
| `2358734848` | Hardware buddy |

#### Flags Now in Force-ON Defaults Map (uNi) in v1.8555.2

| Flag ID | Purpose | Notes |
|---------|---------|-------|
| `2940196192` | coworkArtifacts | Added to force-ON defaults map |

#### Removed in v1.8555.2

| Flag ID | Was | Notes |
|---------|-----|-------|
| `658929541` | Lock mid-session model changes (LAM setModel buffer) | Completely removed from `wt()` calls |
| `2815031518` | CCD lock mid-session model change (LocalSessionManager) | Completely removed from `wt()` calls |

#### Removed Value Flags in v1.8555.2

| Flag ID | Was | Notes |
|---------|-----|-------|
| `2921038508` | Cowork memory guide prompt text | Completely removed |

#### New in v1.1.9134

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `66187241` | `CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES` for LAM/Cowork sessions | No |
| `1585356617` | Epitaxy routing - SSH session routing, spawned session tools, system prompt append. When on, sessions route to `/epitaxy?openSession=` instead of `/claude-code-desktop/` | No |
| `2199295617` | AutoArchiveEngine — auto-archives sessions when PRs close | No |
| `3792010343` | `CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES` for CCD (non-LAM) sessions | No |

#### Removed in v1.1.9134

| Flag ID | Was | Notes |
|---------|-----|-------|
| `3196624152` | Phoenix Rising updater | Completely removed |

#### New in v1.1062.0

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `2114777685` | Cowork onboarding / CU-only mode (`show_onboarding_role_picker` tool) | No |
| `3371831021` | `cuOnlyMode` — computer-use-only session variant | No |

#### New in v1.2773.0

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `2140326016` | Author-supplied bin stubs error enforcement | No |
| `2216480658` | VM outputs directory mounting | No |
| `3858743149` | `maxThinkingTokens` config (configurable thinking budget, default 4000, min 1024) | No |

#### Removed in v1.2773.0

| Flag ID | Was | Notes |
|---------|-----|-------|
| `1585356617` | Epitaxy routing — SSH session routing | Completely removed |
| `2199295617` | AutoArchiveEngine — auto-archives sessions when PRs close | Completely removed |
| `4201169164` | Remote orchestrator ("manta") — was already hardcoded off | Completely removed |

#### New in v1.5354.0

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `451382573` | `DISABLE_BRIEF_MODE_STOP_HOOK` env var for cowork/LAM sessions | No |
| `839037100` | Cowork OAuth configs — gates OAuth config loading | No |
| `939257113` | Dispatch child session detection — `isRemoteDispatchChild` qualifier | No |
| `975112542` | Cowork memory remote sync — `canSyncCoworkMemoryRemotely()` | No |
| `1696890383` | `CLAUDE_COWORK_MEMORY_GUIDE` env — passes memory guide to cowork sessions (also in force-ON defaults) | No |
| `1824824999` | Consolidate-memory skill v2 — configurable descriptions via `1004628546` | No |
| `1928275548` | framebufferPreview feature — dev-gated (inside `MW()`) | No (dev-only) |
| `2216901299` | Org policy backend check — remote management policy enforcement | No |
| `2393677837` | PreToolUse hook for worktree-aware tool input validation | No |
| `2979038612` | Session notifications — `queueSessionNotification` for model switch, folder access | No |
| `3023518717` | Updater rollback detection — extends auto-update triggers | No |
| `4019128077` | Cowork browser/CU `alwaysLoad` — forces all CU MCP tools to always load | No |
| `4141490266` | Framebuffer system prompt injection — adds instructions when Framebuffer server active | No |

#### New Value/Object Flags in v1.5354.0

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `1004628546` | `lp()` | Configurable consolidate-memory skill description/prompt | No |
| `3229517805` | `lp()` | `runScheduledTaskEnabled` (default `true`) — scheduled task execution gate | No |

#### New Listener Flags in v1.5354.0

| Flag ID | Purpose |
|---------|---------|
| `2345515473` | Sessions-bridge account-change reevaluation |

#### New in v1.6259.0

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `982691970` | Cowork plugin host ops gate (dynamic import) | No |
| `1802019210` | Cowork plugin upload migration gate (dynamic import) | No |
| `2307090146` | Plugin OAuth storage gate (also added to force-ON defaults map) | No |

#### New Value/Object Flags in v1.6259.0

| Flag ID | Type | Purpose | Patched? |
|---------|------|---------|----------|
| `873030668` | `lp()` | GrandPrix partner config (salt + partner entries) | No |
| `1126577245` | `lp()` | Cowork memory remote sync config | No |
| `2921038508` | `lp()` | Cowork memory guide prompt text | No |

#### Removed in v1.6259.0

| Flag ID | Was | Notes |
|---------|-----|-------|
| `839037100` | Cowork OAuth configs gate | Completely removed |

#### Removed in v1.6608.0

| Flag ID | Was | Notes |
|---------|-----|-------|
| `1306813456` | Operon/Nest gate | Completely removed (operon feature removed) |
| `1496450144` | `CLAUDE_CODE_ENABLE_TASKS` env var | Completely removed |
| `2216480658` | VM outputs directory mounting | Completely removed |
| `2433104842` | Operon/CU-related | Completely removed |
| `2486083521` | Operon/CU-related | Completely removed |
| `4019128077` | Cowork browser/CU `alwaysLoad` | Completely removed |

#### New Server-Side GrowthBook Flags in v1.6608.2

21 new server-side GrowthBook flag IDs observed. These are **not** feature flags in the static registry (`Np()` in v1.8555.2, was `eD()` in v1.8089.0, `pw()` in v1.6608.2); they are server-side toggles read via `wt()` (was `St()` in v1.8089.0, `pt()` in v1.6608.2) at runtime. All function names unchanged from v1.6608.1.

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `66187241` | `CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES` for local-agent sessions | No |
| `451382573` | `DISABLE_BRIEF_MODE_STOP_HOOK` for dispatch sessions | No |
| `658929541` | Lock mid-session model changes when message buffer non-empty | No |
| `939257113` | Dispatch subscription check (`isRemoteDispatchChild` qualifier) | No |
| `975112542` | Cowork memory remote sync (`canSyncCoworkMemoryRemotely()`) | No |
| `1496676413` | SSH plugin/MCP stripping — gates plugin and MCP forwarding to SSH sessions **(removed upstream v1.18286.0 - gate went unconditional)** | No - Patch 3n deleted |
| `1696890383` | Cowork memory guidelines injection (`CLAUDE_COWORK_MEMORY_GUIDE` env) | No |
| `1824824999` | Memory-consolidation skill config (configurable descriptions) | No |
| `2049450122` | Session handoff — cross-device session activity broadcasting | No |
| `2114777685` | Cowork-only MCP tool (`show_onboarding_role_picker`) | No |
| `2140326016` | Hard-fail on author-supplied bin/ stubs | No |
| `2192324205` | Tool use result filtering (dispatch structured content forwarding) | No |
| `2216901299` | Org policy backend check — remote management policy enforcement | No |
| `2393677837` | PreToolUse hook for worktree-aware permission blocking | No |
| `2800354941` | Sort plugin skills alphabetically — deterministic ordering | No |
| `2815031518` | CCD lock mid-session model change (LocalSessionManager equivalent) | No |
| `2979038612` | Notify user on missing session folders (`queueSessionNotification`) | No |
| `3023518717` | Auto-update nudge — extends auto-update triggers (rollback detection) | No |
| `3371831021` | Cowork CU-only mode (`COWORK_CU_ONLY`) | No |
| `3792010343` | `CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES` for CCD (non-LAM) sessions | No |
| `4141490266` | Extended tool actions (framebuffer system prompt injection) | No |

**Note:** Many of these flag IDs already appeared in earlier version sections (e.g., `66187241` and `3792010343` in v1.1.9134, `451382573` in v1.5354.0). They are listed here because they were newly observed in server-side GrowthBook payloads for v1.6608.2, confirming they remain active.

#### MCP Registration Renames in v1.6608.2

| Old | New | Context |
|-----|-----|---------|
| `lrA()` | `BrA()` | MCP server registration function |
| `MG` | `I_` | MCP-related variable |
| `VqA` | `xSA` | MCP-related variable |
| `Y7()` | `pq()` | MCP-related function |

**Note:** `lrA()`→`BrA()` was already noted in the v1.6608.1 version history entry. The remaining three renames (`MG`→`I_`, `VqA`→`xSA`, `Y7()`→`pq()`) are new in v1.6608.2.

#### Removed in v1.5354.0

| Flag ID | Was | Notes |
|---------|-----|-------|
| `365342473` | `shouldScrubTelemetry` (value flag) | Completely removed from codebase |

#### New in v1.4758.0

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `1992087837` | chillingSlothPool — concurrent session pooling | No — force retired 2026-07-13; follows server rollout, opt-in via .jsonc growthbookOverrides (Patch 3's merger still marks the chillingSlothPool capability supported) |
| `3732274605` | markTaskComplete — task completion feature | ~~**Yes** — forced ON in `enable_local_agent_mode.nim`~~ **REMOVED in v1.17282.0** (flag gone from bundle; the patch's markTaskComplete force-ON entry is now a vestigial no-op, but the patch was intentionally left unchanged) |

#### New in v1.3883.0

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `2049450122` | Session handoff — gates cross-device session activity broadcasting (`com.anthropic.claude.session` NSUserActivity identifier) | No |
| `2192324205` | Dispatch structured content forwarding — gates whether `dispatch_child` and `code` structured content kinds pass the message filter (in the rjt() function patched by `fix_dispatch_linux.nim`) | No |

#### New in v1.3561.0

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `1496676413` | SSH session plugins/MCP forwarding — gates plugin and MCP server forwarding to SSH remote sessions (6 call sites in session start, spawn, and MCP resolution) **(removed upstream v1.18286.0 - gate went unconditional)** | No - Patch 3n deleted |
| `2023768496` | Trusted device token — gates `coworkTrustedDeviceToken` read/write for cowork sessions | No |

**Also:** `123929380` (coworkKappa) added to force-ON defaults map — Anthropic enabling consolidate-memory by default before server config loads.

#### New in v1.3036.0

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `658929541` | LocalAgentModeSessionManager `setModel` buffer check — allows model-switch when `messageBuffer.length>0` (ccd_lock mitigation) | No |
| `1496450144` | `CLAUDE_CODE_ENABLE_TASKS` env var — enables the new Tasks CLI feature (gated alongside `CLAUDE_CODE_SKIP_PRECOMPACT_LOAD`) | No |
| `2800354941` | Alphabetical sort for plugin/skill lists and system-prompt skills — deterministic ordering | No |
| `2815031518` | LocalSessionManager `setModel` buffer check — CCD-session equivalent of `658929541` (ccd_lock mitigation) | No |

#### Removed in v1.3036.0

| Flag ID | Was | Notes |
|---------|-----|-------|
| `159894531` | ENABLE_TOOL_SEARCH env-var override (was forced ON by our patch) | **Completely removed — the Desktop-side `ENABLE_TOOL_SEARCH="false"` override is gone. User's `~/.claude/settings.json` now passes through unmolested. Our Patch 3c was removed.** |
| `919950191` | ENABLE_TOOL_SEARCH for LAM sessions (was new in v1.2773.0) | Completely removed |
| `2678455445` | MCP SDK server mode | Completely removed |

#### New in v1.2581.0

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `123929380` | coworkKappa / `consolidate-memory` skill — reflective pass over memory files (merge, prune, fix). Also gates session context building for typeless sessions. | No — force retired 2026-07-13; follows server rollout, opt-in via .jsonc growthbookOverrides |

#### Removed in v1.2581.0

| Flag ID | Was | Notes |
|---------|-----|-------|
| `4040257062` | Memory path routing — nested memory dir for non-session contexts | Completely removed from codebase |

#### New in v1.1348.0

| Flag ID | Purpose | Patched? |
|---------|---------|----------|
| `4040257062` | Memory path routing — nested memory dir for non-session contexts | No (**removed in v1.2581.0**) |

#### Removed in v1.1348.0

| Flag ID | Was | Notes |
|---------|-----|-------|
| `927037640` | Subagent model config (Js() value flag) | Completely removed from codebase |
| `3190506572` | Chrome permission control (skip_all_permission_checks, disable_javascript_tool) | Completely removed from codebase |

#### Removed in v1.1062.0

These dispatch-era flags were removed from GrowthBook boolean calls (code may still reference them but they no longer fire):

| Flag ID | Was | Notes |
|---------|-----|-------|
| `3558849738` | Dispatch/Spaces feature | Still used as constant `PLe` + `hI()` wrapper + listener, but not in direct boolean calls |
| `3572572142` | Sessions-bridge init (Dispatch) | Still has active listener `LI("3572572142", ...)` |
| `4201169164` | Remote orchestrator ("manta") | Fully removed |
| `1585356617` | Epitaxy routing | Removed |
| `2199295617` | AutoArchiveEngine | Removed |
| `2860753854` | System prompt override (boolean call) | Removed from boolean calls (still exists as value flag) |

### Object/Value Flags (Pr())

`Lh()` reads single-value flags (reads `.value` directly from `CQ` storage); `Pr()` reads structured object flags with key+schema.

| Flag ID | Type | Purpose |
|---------|------|---------|
| `254738541` | fs() | Prompt text (**new in v1.1348.0**) |
| `365342473` | wA() | shouldScrubTelemetry (default: `true`) (**new in v1.1348.0**) |
| `476513332` | wA() | Update check interval ticks config |
| `554317356` | wA() | Timer interval config |
| `1677081600` | wA() | Custom prompt/instruction text |
| `1748356779` | wA() | System prompt / user prompt template config |
| `1893165035` | wA() | SDK error auto-recovery config (`{enabled, categories}`) — categories include `sdk_binary_missing`, `sandbox_deps_missing`, `filesystem_error` (**new in v1.2278.0**) |
| `1978029737` | fs() | Session config (skillsSyncIntervalMs, artifactMcpConcurrencyLimit, artifactSampleConcurrencyLimit, idleGraceMs, disableSessionsDiskCleanup, sessionsBridgePollIntervalMs, coworkMessageTimeoutMs, coworkWebFetchViaApi, coworkNativeFilePreview, coworkWebFetchPrompt, memoryIndexSnapshotIdleMs, peakHoursStartPst, peakHoursEndPst) |
| `2860753854` | wA() | System prompt override text |
| `2893011886` | fs() | Wake scheduler config (enabled, scheduledTasksWakeEnabled, minLeadTimeMs, chainIntervalMs, batteryIntervalMs, acIntervalMs) |
| `3300773012` | fs() | Scheduled tasks config (skillDescription, skillPrompt, scheduledTaskPostWakeDelayMs, dispatchJitterMaxMinutes) |
| `3586389629` | wA() | Connection timeout config |
| `3758515526` | fs() | Default marketplace repo config (repo, repoCCD) |
| `3858743149` | fs() | maxThinkingTokens config (default 4000, min 1024) (**new in v1.2773.0**) |
| `4066504968` | fs() | Setup-cowork skill config (skillDescription, skillPrompt) (**new in v1.1348.0**) |

### Listener Flags (Bm())

| Flag ID | Purpose |
|---------|---------|
| `180602792` | midnightOwl prototype (quick access overlay feature) (**new in v1.8089.0**) |
| `1978029737` | Skills plugin sync / poll sleep kick |
| `2345515473` | Sessions-bridge account-change reevaluation |
| `2940196192` | Artifacts changed listener - triggers re-emit on flag toggle |
| `3572572142` | Sessions-bridge on/off toggle |
| `mpt` (`3558849738`) | Dispatch/Spaces feature - used via variable reference |

## What We Patch on Linux

### enable_local_agent_mode.nim

**Patch 1 - Individual functions:** Remove the `process.platform!=="darwin"` (or compound darwin/win32) gate from the remaining platform-gated feature function(s) (only quietPenguin as of v1.17377; the count varies per release and the patch accepts >=1 match). **Patch 1b (yukonSilver) is a pure regression guard** - upstream's official Linux `.deb` has native Cowork support (linux->"unix" VM-bundle key + `eo.files[e_A("linux")][arch]` gated on the real `are()` KVM probe), so nothing is injected; the guard fails the build loud if that native path ever disappears.

**Patch 3 - merger override (5 keys as of v19.56994.1, re-checked at v20.3155.1: all five keys still in the registry and the Zod schema; `quietPenguin`, `chillingSlothLocal` and `chillingSlothPool` were dropped with their upstream features):** Append to the async merger's return object:
```javascript
,louderPenguin:{status:"supported"},chillingSlothFeat:{status:"supported"},ccdPlugins:{status:"supported"},computerUse:{status:"supported"},computerUseRollout:{status:"supported"}
```

The spread order ensures our values win over the static registry. **`chillingSlothPool` is vestigial since v1.28929.0** - the feature left the registry and the Zod schema (flag `1992087837` survives only as the worktree warm-pool gate). The injected key is harmless: the features schema is a non-strict zod object, so the IPC handler's `safeParse(...).success` guard still passes with the unknown key (verified empirically against the v1.28929.0 zod chunk). Drop the key from the override list the next time the patch is edited. **Deliberately NOT overridden:** `yukonSilver` / `yukonSilverGems` / `coworkKappa` / `coworkArtifacts` status objects - those must reflect upstream's native VM-capability probe (`are()`: /dev/kvm, OVMF, qemu, virtiofsd); force-marking them would mask a real unavailable state and turn the honest "install QEMU" message into a generic VM-spawn failure. The GrowthBook flag force-flips are separate and kept: `coworkKappa` `123929380` (3b), `coworkArtifacts` `2940196192` (3c), `chillingSlothPool` `1992087837` (3d), plus the 3g-3p set (Patch 3f `ENABLE_TOOL_SEARCH` `1129419822` was disabled 2026-07-11 - the forced flag only injected a dead ToolSearch tool into LAM sessions; it follows server rollout now). `markTaskComplete` (former Patch 3e, flag `3732274605`) was removed upstream in v1.17282.0 and the sub-patch was deleted.

**Platform spoofs removed (2026-07-02, issue #173):** former sub-patches 5 (HTTP header `anthropic-client-os-platform: darwin`), 5b (Macintosh User-Agent), 6 (`getSystemInfo` IPC -> `win32`) and 8 (`navigator.platform="Win32"` + Windows userAgentFallback) are GONE. They were MSIX-era workarounds; against the official Linux `.deb` they made the remote claude.ai renderer see Windows and block Cowork ("Cowork is not currently supported on Windows"). The app now reports `linux` everywhere, guarded by a positive assertion that the header builder sends the raw `.platform` read. **The GrowthBook force-flips stay regardless:** a live post-fix session's `/api/desktop/features` payload (disk cache `~/.config/Claude/fcache`) serves all 200 features as `null` with zero rules ("0 changed" vs the spoofed-era cache), so honest platform reporting unlocks nothing server-side - without the flips, every gated lookup returns null and the features switch off.

### Cowork on Linux (experimental)

As of the official Linux `.deb`, Cowork runs on Anthropic's **native Linux VM backend** bundled in the package (cowork-linux-helper + virtiofsd + smol-bin + QEMU/OVMF; requires `/dev/kvm`). The MSIX-era wiring is gone:

- **`fix_cowork_linux.nim` and the rest of the cowork-wiring cluster were removed** in the `.deb` pivot - the official build ships the VM client loader with native Linux support
- **`claude-cowork-service`** (the separate Go daemon) is **deprecated** and no longer used; Cowork now works through the official native backend
- The only remaining Cowork patch is **`fix_cowork_firmware_paths_linux.nim`** (adds non-Debian OVMF firmware paths *and* non-Debian `virtiofsd` paths to the VM capability probe)
- `yukonSilver` / `yukonSilverGems` are **NOT overridden** - their status comes from upstream's native VM-capability probe, so a KVM-less or QEMU-less host honestly reports Cowork unavailable (with the actionable reason) instead of failing at VM spawn
- **The bundled `resources/virtiofsd` fallback is Ubuntu-22.04-only** (verified v1.17377.2: `Uoi()`'s upstream `os-release id==="ubuntu" && versionId.startsWith("22.")` gate) - on every other distro, incl. Arch/Fedora/NixOS, `virtiofsdPath` resolves to `null` unless a *system* `virtiofsd` exists at one of the probed absolute paths. `claude-desktop --diagnose`'s Cowork replica previously checked the bundled path unconditionally (missing that gate), so it could report a false "SHOULD pass" that disagreed with the real in-app probe on non-Ubuntu-22.04 hosts ([#177](https://github.com/patrickjaja/claude-desktop-bin/issues/177), fixed alongside the new NixOS `/run/current-system/sw/bin/virtiofsd` candidate).

### Dispatch on Linux (upstream-native — patch removed)

Dispatch is a remote task orchestration feature that lets you send tasks from your phone to your desktop. It's built on top of the Cowork sessions infrastructure and uses Anthropic's "environments bridge" API.

**Architecture:** Desktop registers with `POST /v1/environments/bridge`, then long-polls `GET /v1/environments/{id}/work/poll` for incoming work from the mobile client. All traffic routes through Anthropic's servers over TLS — no inbound ports needed.

**Status (v1.17377):** `fix_dispatch_linux.nim` has been **removed**. Dispatch works on Linux with no patch — live-tested by sending a task from phone to desktop and receiving the rendered response. Over several releases upstream shipped every piece the patch used to force. For the historical record, the patch used to change:
1. **Sessions-bridge init gate** (flags `3572572142` + `4201169164`) — forced the combined init gate ON; now inits on Linux natively.
2. **Remote session control** (flag `2216414644`) — bypassed the `channel:"mobile"` throw; now permitted on Linux.
3. **Platform label** — added `case"linux":return"Linux"`; upstream now returns "Linux" via a ternary.
4. **Telemetry gate** — extended the darwin||win32 gate to Linux; upstream dropped the platform gate entirely.

If a future release breaks phone→desktop Dispatch on Linux, re-check these four before re-introducing a patch.

**Note on `operon` (Nest):** Completely removed in v1.6608.0. Previously required VM infrastructure (120+ IPC endpoints across 31 sub-interfaces). See [Operon Tool Inventory](#operon-tool-inventory-v116170) below for the historical model-facing toolset.

**No patching needed for:**
- Keep-awake (`powerSaveBlocker`) — works on Linux via Electron API
- Bridge state persistence — uses `userData` path, works on Linux
- CCR transport — pure HTTP/SSE, platform-agnostic
- OAuth configs — same endpoints for all platforms

### Remote Orchestrator ("Manta Desktop") — new in v1.1.8629

The **Remote Orchestrator** (codename "manta", flag `4201169164` / `yukon_silver_manta_desktop`) is an alternative to local Cowork. Instead of running a local `cowork-svc` process, it connects to Anthropic's cloud infrastructure via WebSocket (`wss://bridge.claudeusercontent.com`) to run Cowork/Dispatch sessions remotely.

**Flow:**
1. Calls `findOrchestrationRemoteEnvironment()` → looks for an `anthropic_cloud` environment via `/v1/environments`
2. Creates a CCR (Claude Code Remote) session on Anthropic's servers
3. Connects via WebSocket bridge (`/v2/ccr-sessions/devices/{org}_{account}/mcp`)
4. Skips local env registration & work polling — the cloud handles it

**Three ways to enable:**
1. GrowthBook flag `4201169164` — server-side, not enabled for Linux users
2. Env var `CLAUDE_COWORK_FORCE_REMOTE_ORCHESTRATOR=1` — force override
3. Developer setting `isMantaDesktopEnabled` (requires restart)

**Sessions-bridge gate interaction:** The sessions-bridge init gate variable `h` is now `h = f || p` where `f` = flag `3572572142` (dispatch) and `p` = flag `4201169164` (remote orchestrator). Our Patch A forces `h=!0`, which opens the gate for both features. However, the remote orchestrator has its own separate `isRemoteOrchestratorEnabled()` check — our patch doesn't force that.

**Linux status:** Not tested. The remote orchestrator bypasses the need for local `cowork-svc` entirely, which could simplify the Linux Cowork stack. However, it requires Anthropic's backend to return an `anthropic_cloud` environment, which may be limited to Pro accounts or not yet rolled out. Setting `CLAUDE_COWORK_FORCE_REMOTE_ORCHESTRATOR=1` would attempt the connection but likely fail with "No anthropic_cloud environment found" until Anthropic enables it server-side.

**Related env vars:**
- `CLAUDE_COWORK_FORCE_REMOTE_ORCHESTRATOR` — force enable remote mode
- `CLAUDE_REMOTE_TOOLS_BRIDGE_URL` — override WebSocket bridge URL (default: `wss://bridge.claudeusercontent.com`)

### Operon Tool Inventory (v1.1617.0)

When Operon is active (flag `1306813456`), the model gets access to a rich toolset organized in 4 categories. These are **NOT MCP tools** — they are dispatched through Operon's internal `_executeBrainTool()` / `_executeComputeTool()` routing, not the MCP protocol.

#### Brain Tools (`d3e` routing table, built via `Z0()`)

**Tool Router** (routed via `_handleX` methods):

| Tool | Handler | Status |
|------|---------|--------|
| `ask_user` | `_handleAskUser` | Active |
| `search_agents` | `_handleSearchAgents` | Active |
| `search_skills` | `_handleSearchSkills` | Active |
| `create_skill` | `_handleCreateSkill` | Active |
| `generate_plan` | `_handleGeneratePlan` | Active |
| `update_step_status` | `_handleUpdateStepStatus` | Active |
| `render_dashboard` | `_handleRenderDashboard` | **DISABLED** — `"disabled pending sandbox hardening (T12421, mitigation 25263)"` |
| `patch_dashboard` | `_handlePatchDashboard` | **DISABLED** — same sandbox hardening gate |
| `read_dashboard` | `_handleReadDashboard` | Active |
| `request_network_access` | `_handleRequestNetworkAccess` | Active |
| `request_host_access` | `_handleRequestHostAccess` | Active |

**Delegator** (multi-agent orchestration, also in `RNn` table):

| Tool | Handler | Description |
|------|---------|-------------|
| `delegate_to` | `_handleDelegation` | Delegate task to another agent |
| `delegate_subtask` | `_handleSubtaskDelegation` | Spawn a subtask to an agent |
| `stop_child` | `_handleStopChild` | Stop a child agent |
| `wait_for_notification` | `_handleWaitForNotification` | Wait for async notification from child |

All brain tools are collected in the `L$n` array as Anthropic-format tool schemas (with `input_schema`).

#### Compute Tools (`u3e` array, with `parameters` + `handler`)

| Tool | Variable | Description |
|------|----------|-------------|
| `bash` | `LPn` | Shell command execution |
| `python` | `FPn` | Python code execution (via `I5e()`) |
| `r` | `UPn` | R code execution |
| `save_artifacts` | `t6n` | Save output artifacts |
| `manage_environments` | `d6n` | Manage compute environments |
| `manage_packages` | `f6n` | Manage installed packages |
| `fetch_article_fulltext` | `N6n` | Fetch full text of a web article |

Special handling set `SNn`: `python`, `r`, `manage_environments`, `manage_packages`.

#### Dynamic Tool

| Tool | Description |
|------|-------------|
| `skill` | Dynamically built via `Z0()`, pushed into `_computeTools`. Handled in both `_executeLocalTool` and `_executeComputeTool` |

#### Internal LLM Tools (not model-facing — forced `tool_choice` in internal calls)

| Tool | Variable | Purpose |
|------|----------|---------|
| `report_input_files` | `hNn` | Identify all input files read during code generation |
| `select_relevant_inputs` | `mNn` | Select which inputs contributed to outputs |
| `summarize_conversation` | `zer`/`vvn()` | Context compaction / conversation summarization |
| `create_work_item` | `Izn` | Create structured work items from context |

These are never exposed to the user-facing model. They are used by Operon internally with forced `tool_choice:{type:"tool",name:"..."}`.

#### Anthropic API Built-in Tool

| Tool | Type ID | Gating |
|------|---------|--------|
| `web_search` | `web_search_20250305` | `enable_web_search` flag |

Not an MCP or Operon tool — passed directly in the API request as `{type:"web_search_20250305",name:"web_search"}`. Referenced in the `Nzn` exclusion set: `new Set([...u3e.map(t=>t.name),"skill","request_network_access","request_host_access","tool_search_tool_regex","code_execution","web_search","web_fetch"])`.

#### Cowork Command (not a standard tool)

| Name | Description | Scope |
|------|-------------|-------|
| `context` | Show what's using your context window | `cowork` |

Defined in `ODt` array alongside `AskUserQuestion` and `ExitPlanMode`. UI command, not a tool-use tool.

### Operon Sub-Interfaces (v1.1617.0)

33 sub-interfaces (unchanged from v1.1348.0):

`OperonAgentConfig`, `OperonAgents`, `OperonAnalytics`, `OperonAnnotations`, `OperonApiKeys`, `OperonArtifactDownloads`, `OperonArtifacts`, `OperonAssembly`, `OperonAttachments`, `OperonBootstrap`, `OperonCloud`, `OperonConversations`, `OperonDesktop` (**new**), `OperonEvents`, `OperonExportBundle`, `OperonFolders`, `OperonFrames`, `OperonHostAccess`, `OperonHostAccessProvider`, `OperonImageProvider`, `OperonMcp`, `OperonMcpToolAccessProvider` (**new**), `OperonNotes`, `OperonPreferences`, `OperonProjects`, `OperonQuitHandler`, `OperonReplay`, `OperonSDK`, `OperonSecrets`, `OperonServices`, `OperonSessionManager`, `OperonSkills`, `OperonSkillsSync`, `OperonSystem`

### Features we do NOT enable

| Feature | Reason |
|---------|--------|
| `nativeQuickEntry` | Requires macOS Swift code |
| `quickEntryDictation` | Requires macOS Swift code |
| `plushRaccoon` | Dictation shortcut, macOS-only |
| `wakeScheduler` | Requires macOS Login Items API + macOS >= 13.0 |
| `framebufferPreview` | Dev-only (PM() gate) |
| `iosSimulator` | Dev-only + macOS-only |
| `androidEmulator` | Dev-only + macOS-only |
| `grandPrix` | macOS-only, requires connected device pairs |
| `tearOffHalo` | macOS >= 13 only, uses `@ant/claude-swift` |
| `grandPrixRequest` | macOS-only, requires GrandPrix service |
| `bootstrapConfig` | Dev-only (PM() gate) |
| ~~`coworkArtifacts`~~ | Follows server rollout on Linux (no platform gate; force retired 2026-07-13, .jsonc opt-in `2940196192`; the merger override list never included cowork* keys) (**new in v1.3883.0**) |
| ~~`coworkKappa`~~ | Follows server rollout on Linux (no platform gate; force retired 2026-07-13, .jsonc opt-in `123929380`; the merger override list never included cowork* keys) |

### Known Issues (v1.3883.0)

No known issues. Computer-use is fully integrated into `index.js` since v1.1.8359 and working on Linux.

## Debugging Feature Flags

### Check if a feature is reaching the renderer

In the renderer DevTools console:
```javascript
// Features are sent via IPC - check what the renderer received
// Look for the feature-flags IPC channel in the Network/IPC tab
```

### Verify tse patch applied correctly

```bash
# After patching, search for the override string
rg -a 'computerUseRollout:\{status:"supported"\}' /path/to/index.js
```

### Pattern anchor stability

Feature name strings are stable across versions because they're IPC identifiers used by both main and renderer processes. The `yukonSilverGems:await \w+\(\)` pattern uses the feature name as anchor and `\w+` for the minified function name.

### When updating for new versions

1. Check if `SIA` structure changed (new features added, order changed)
2. Check if PM()-wrapped features changed
3. Verify feature name strings haven't been renamed (unlikely - they're IPC contracts)
4. Test with `./scripts/validate-patches.sh`

## Version History

| Version | Static Registry | Async Merger | Gate Function | Notable Changes |
|---------|-----------------|--------------|---------------|-----------------|
| v18.35363.2 | `hz()` (chunk `index.chunk-2msQmYUI.js`) | `xEn(e)`, anchor `{...hz(),...Fe}}` | `T5i(e)` | **Bump v18.19841.1 -> v18.35363.2 (re-minify; Electron 45.6.1, Claude Code 2.1.335, Agent SDK 0.3.335).** Registry `hz()` (+10 capability keys: `androidEmulatorDebugToolsOff`, `appMessages`, `appViewReports`, `ccdTaskDeleteStopsRuns`, `coworkMemorySwitchAtLaunch`, `eagerCookie`, `fabledGlacier`, `fabledGlacierSets`, `frolickingThistle`, `iosSimulatorDebugToolsOff`), supported const `uz`, production gate `T5i(e)`. GrowthBook readers: `Y` (`isFeatureEnabled`), `Wg` (`isFeatureEnabledWithDefault`), `Hg` (`getFeatureValue`), `a_` (`getParsedFeatureValueForKey`), `Rg` (`onFeatureChange`), `zg` (`observeFeatureGate`), `Bg` (`peekFeatureGate`), `Kg` (`peekBooleanFeature`), `Gg` (`readBooleanFeature`); store setter `D1t(e,t,n=null)` (store `Tg`, tag `Eg`, identity slot `W$t`, transform `b1t`). Flag IDs `1,426 -> 1,555` (`+139, -10`), numerically sorted in `js/growthbook_overrides.js` and `docs/claude-desktop-extra.jsonc`; Deployment keys `245 -> 248`. `enable_local_agent_mode.nim` applies cleanly without changes. |
| v6.28899.2 | `Cz()` (chunk `index.chunk-CMMDcOF6.js`) | `Ybi(e)`, anchor `{...Cz(),...we}}` after `return await _mi(),KR()!==Te&&Tz()&&Ez(),` | `Kvi(e)` | **Bump v5.11492.5 -> v6.28899.2 (major-number bump, re-minify; 604 -> 696 `index.chunk-*` files; Electron 45.3.3; new `launcher.js` / `earlyShell.js`).** Registry `cG()` -> `Cz()` (+15 keys, -0), merger `rEi(e)` -> `Ybi(e)` (41 -> 46 override keys; the return is now a comma sequence, so `enable_local_agent_mode.nim` matches `(?:return|,){...REG(),...LOCALS}}`), production gate `ZW(e)` -> `Kvi(e)`, supported const `$W` -> `yz`. GrowthBook readers -> `Y`/`gv`/`pv`/`Dv`/`lv`/`uv`/`dv`/`_v`/`vv` (dotted `.GEt`/`.KEt`/`.BEt`/`.HEt`/...), 28 -> 35 exports; setter -> `RZt(e,t,n=null)` (store `Y_`, tag `X_`, new identity slot `cZt`, transform `NZt`; `add_growthbook_overrides.nim` re-fitted); 3p rule tables `FHn` + `IHn`. Flag IDs 879 -> 1150 (+290, -19); the seven keys forced by `enable_local_agent_mode.nim` all still present; see "New Flags in v6.28899.2". |
| v5.11492.5 | `cG()` (chunk `index.chunk-DOKiptke.js`) | `rEi(e)`, anchor `return{...cG(),...ye}}` | `ZW(e)` | **Bump v5.1231.0 -> v5.11492.5 (re-minify; 582 -> 604 `index.chunk-*` files; v5.11492.0/.2 auto-released in between).** Registry `BG()` -> `cG()` (154 -> 156 keys: +`trustedFolders`, +`unsendBehindATurn`), merger `qvi(e)` -> `rEi(e)` (41 override keys, unchanged), production gate `Zgi(e)` -> `ZW(e)`, supported const `IG` -> `$W`. GrowthBook readers -> `X`/`qb`/`Hb`/`nx`/`Vb`/`Bb`/`Jb`/`Yb`; setter -> `A_t` (store `kb`, tag `Ib`, transform `P_t`; 3p rule tables `S_t`+`C_t`, 270 entries). Flag IDs 854 -> 879 (+26, -1 `4185841952`); deployment keys 213 -> 217 (+4); the seven keys forced by `enable_local_agent_mode.nim` all still present; see "New Flags in v5.11492.5". |
| v5.1231.0 | `BG()` (chunk `index.chunk-4DJuDgNS.js`) | `qvi(e)`, anchor `return{...BG(),...ye}}` | `Zgi(e)` | **Bump v4.23118.1 -> v5.1231.0 (major-number bump, re-minify; 510 -> 582 `index.chunk-*` files).** Registry `jG()` -> `BG()` (+`androidEmulatorDelete`, `lowDataDownloadPause`, `partnerApprovalCall`, `remoteFileDownload`, `snugglyPeach`, `unsendKeepsOtherWork`, `unsendNamesMessage`), merger `Xsi(e)` -> `qvi(e)` (+`partnerApprovalCall`), production gate `bG(e)` -> `Zgi(e)`, supported const `P_` -> `IG`. GrowthBook readers -> `X`/`Hb`/`Rb`/`Kb` (`Gb` with default). Flag IDs 777 -> 854 (+79, -2); the seven keys forced by `enable_local_agent_mode.nim` all still present; see "New Flags in v5.1231.0". |
| v4.23118.1 | `jG()` (chunk `index.chunk-k6x_9PBk.js`) | `Xsi(e)`, anchor `return{...jG(),...ye}}` | `bG(e)` | **Point fix v4.23118.0 -> v4.23118.1 (re-minify, 509 -> 510 `index.chunk-*` files, these names kept).** Flag IDs 777 -> 777 (+0, -0); `1358805273` re-described as the PATH-narrowing kill switch. |
| v4.23118.0 | `jG()` (chunk `index.chunk-BKTPbgey.js`) | `Xsi(e)`, anchor `return{...jG(),...ye}}` | `bG(e)` | **Bump v4.16336.0 -> v4.23118.0 (re-minify; 523 -> 509 `index.chunk-*` files).** Registry `rq()` -> `jG()` (+`quietOrchard`, `simulatorSessionScope`, `simulatorScreenshotFlight`, all static unavailable), merger `n5r(e)` -> `Xsi(e)`, production gate `f6r(e)` -> `bG(e)`, supported const `$K` -> `P_`. GrowthBook readers -> `X`/`fx`/`ox`/`gx`. Flag IDs 744 -> 777 (+39, -6); see "New Flags in v4.23118.0". |
| v4.16336.0 | `rq()` (chunk `index.chunk-TuGbd4ew.js`) | `n5r(e)`, anchor `return{...rq(),...he}}` | `f6r(e)` | **Bump v4.4212.0 -> v4.16336.0 (re-minify; 494 -> 523 `index.chunk-*` files).** Registry `tJ()` -> `rq()` (138 -> 141 keys: +`ccdPreferredBrowser`, `cloudSessionMentions`, `keptWorktreeDiscardRemote`, `simulatorAndroidQuitShortcut`, -`chatTab`), merger `$Gr(e)` -> `n5r(e)` (37 override keys, unchanged), production gate `lWr(e)` -> `f6r(e)`, supported const `Zq` -> `$K`, Zod schema `M_t` -> `QSt` (139 -> 142, validator `dCt`). GrowthBook readers -> `X`/`$b`/`Zb`/`sx`/`qb`/`Jb`/`Yb`, `readBooleanFeature` -> `ex`, `peekBooleanFeature` -> `tx`. Flag IDs 695 -> 744 (+62, -13); see "New Flags in v4.16336.0". |
| v4.4212.0 | `tJ()` (chunk `index.chunk-CvhJZ02X.js`) | `$Gr(e)`, anchor `return{...tJ(),...he}}` | `lWr(e)` | **Bump v4.29.0 -> v4.4212.0 (re-minify; 483 -> 494 `index.chunk-*` files).** Registry `YK()` -> `tJ()` (137 -> 138 keys: +`projects`, managed `workspace.projectsEnabled`), merger `UUr(e)` -> `$Gr(e)` (37 override keys, unchanged), production gate `$Vr(e)` -> `lWr(e)`, supported const `GK` -> `Zq`, Zod schema `k_t` -> `M_t` (138 -> 139, validator `W_t`). GrowthBook readers -> `jx`/`Mx`/`kx`/`Bx`/`Tx`/`Ex`/`Dx`, `readBooleanFeature` -> `Nx`, `peekBooleanFeature` -> `Px`; setter -> `GXt` (store `fx`). 3p rule tables 220 -> 244. Flags: 695 store-consulted, +32 -9 (`160242894`, `1672337201`, `1825995196`, `1959693801`, `1984014873`, `2062156710`, `2576868839`, `2620213359`, `480673358`, all retired gates); template 672 -> 695 (`CATALOG_EXPECTED` 695). New Linux-relevant gate: `1116624256` (GNOME: Alt tap no longer opens the app-menu popup). enable_local_agent_mode: all anchors match once, no edit. |
| v4.29.0 | `YK()` (chunk `index.chunk-Sq9qOqtc.js`) | `UUr(e)`, anchor `return{...YK(),...he}}` | `$Vr(e)` | **Bump v3.6556.2 -> v4.29.0 (major version, re-minify; 462 -> 483 `index.chunk-*` files).** Registry `Oq()` -> `YK()` (136 -> 137 keys: +`officeHandoffDeviceSigning`), merger `WMr(e)` -> `UUr(e)` (36 -> 37 override keys, +`officeHandoffDeviceSigning`), production gate `gq()` -> `$Vr(e)`, supported const `vq` -> `GK`, Zod schema `_pt` -> `k_t` (137 -> 138, validator `V_t`). GrowthBook readers -> `Qb`/`$b`/`Xb`/`sx`/`Kb`/`qb`/`Jb`, `readBooleanFeature` -> `ex`, `peekBooleanFeature` -> `tx`; setter -> `DXt` (store `Nb`). 3p rule tables 204 -> 220. Flags: 672 store-consulted, +39 -2 (`1709366921`, `3469616823`, both retired gates); template 635 -> 672 (`CATALOG_EXPECTED` 672). enable_local_agent_mode: all anchors match once, no edit, staged test `[PASS] 2/2`. |
| v3.6556.2 | `Oq()` (chunk `index.chunk-Dq5Ox9te.js`) | `WMr(e)`, anchor `return{...Oq(),...me}}` | `gq()` | **Bump v3.1623.4 -> v3.6556.2 (re-minify; 389 -> 462 `index.chunk-*` files). v3.1623.3/.4 were auto-released without an audit (v3.1623.3: registry `VG()`, merger `Vjr(e)`, gate `Qkr()`, schema `rut`, chunk `index.chunk-DzV1Jbrw.js`); diffed against the v3.1623.3 extract, whose flag set equals the v3.1623.0 template.** Registry `VG()` -> `Oq()` (135 -> 136 keys: +`androidEmulatorCreate`), merger `Vjr(e)` -> `WMr(e)` (36 override keys, unchanged), production gate `Qkr()` -> `gq()`, Zod schema `rut` -> `_pt` (136 -> 137, validator `kpt`). GrowthBook readers -> `Px`/`Fx`/`Mx`/`Ux`/`Ox`/`kx`/`Ax`, `readBooleanFeature` -> `Ix`, `peekBooleanFeature` -> `Lx`; setter -> `PWt` (store `fx`). 3p rule tables 203 -> 204 (+`1215234211` forced). Flags: 635 store-consulted, +17 -1 (`2841250005`); template 619 -> 635 (`CATALOG_EXPECTED` 635). Deployment keys 193 -> 196 (+4, -1). Agent SDK 0.3.308 (1 copy). enable_local_agent_mode: all anchors match once, no edit. Bundled Electron 44.9.3. |
| v3.1623.0 | `dW()` (chunk `index.chunk-6Ku8p4x3.js`) | `WMr(e)`, anchor `return{...dW(),...me}}` | `$U()` | **Bump v2.42304.2 -> v3.1623.0 (re-minify; 343 -> 389 `index.chunk-*` files since v2.37337.1). v2.42304.0 and v2.42304.2 were auto-released without an audit (v2.42304.2: registry `wW()`, merger `pCr(e)`, gate `Dxr()`, chunk `index.chunk-DOx99pQU.js`); diffed against the v2.37337.1 extract.** Registry `zW()` -> `dW()` (126 -> 135 keys: +`steerDetachField`, `turnBoxAtReplies`, placeholders `simulatorMiniView`, `trustedFolderSettingsConsent`, `wslLocalFiles`, `wslPreview`, `wslRoutines`, `copperLarkH`, `coworkTextNotTyped`, `sshBrowserPane`; -`surfaceTogglesPreview`), post-processor `xvr` removed, production gate `OW()` -> `$U()`, merger `Svr(e)` -> `WMr(e)` (29 -> 36 override keys), Zod schema `sat` -> `Out` (127 -> 136). Static `sideSessions` now follows GrowthBook `2371478310` at boot (`H7n()`, forced ON in 3p). GrowthBook readers -> `my`/`hy`/`fy`/`Sy`/`cy`/`ly`/`uy`/`xy`, `readBooleanFeature` -> `gy`, `peekBooleanFeature` -> `_y`; 4 new exports `readEvaluatedFeature` (`FHt`), `peekEvaluatedFeature` (`IHt`), `peekRuledBooleanFeature` (`PHt`), `areFeaturesFromNetworkFetch` (`LHt`); setter `lPt` -> `oHt` (store `Yv`). New org-restrictions module (`3215533343`, kill switch `2368147223`) and GrowthBook CU denied-apps list `259215703`. 3p rule tables `z4t`+`B4t` -> `J9t`+`Y9t` (156 -> 203). Flags: 619 store-consulted, +96 -17; template 540 -> 619 (`CATALOG_EXPECTED` 619). Deployment keys 184 -> 193 (+10, -1). enable_local_agent_mode: all anchors match once, no edit. Bundled Electron 44.9.0. |
| v2.37337.1 | `zW()` (chunk `index.chunk-ny8j26BQ.js`) | `Svr(e)`, anchor `return{...zW(),...oe}}` | `OW()` | **Bump v2.31226.1 -> v2.37337.1 (re-minify; 328 -> 343 `index.chunk-*` files). v2.31226.1 was auto-released without an audit; diffed against the v2.26454.0 extract and the v2.31226.0 template.** Registry `kW()` -> `zW()` (122 -> 126 keys: `folderWorktreesListedDiscard`, placeholders `simulatorScreenshotEditor`, `wslTerminal`, `wslMcp`), post-processor `$pr` -> `xvr`, production gate `_W()` -> `OW()`, merger `emr(e)` -> `Svr(e)` (26 -> 29 override keys: +`wslTerminal` `2897767209`, +`wslMcp` `1338660703`, +`simulatorScreenshotEditor` `596004596`), Zod schema `Mrt` -> `sat` (123 -> 127). GrowthBook readers -> `My`/`Ny`/`jy`/`Vy`/`Ty`/`Ey`/`Dy`/`By`, `readBooleanFeature` -> `Py`, new export `peekBooleanFeature` (`Fy`); setter `bMt` -> `lPt` (store `cy`). 3p rule tables `S0t`+`C0t` -> `z4t`+`B4t` (145 -> 156). Flags: +33 store-consulted, -8; template 515 -> 540 (`CATALOG_EXPECTED` 540). Deployment keys 183 -> 184 (+2, -1 `toolPolicyRules`). enable_local_agent_mode: all anchors match once, no edit. Bundled Electron 44.7.0. |
| v2.31226.0 | `kW()` (chunk `index.chunk-DmW0Li4q.js`) | `emr(e)`, anchor `return{...kW(),...ne}}` | `_W()` | **Bump v2.26454.2 -> v2.31226.0 (re-minify; 289 -> 328 `index.chunk-*` files). v2.26454.2 kept every v2.26454.0 name.** Registry `DH()` -> `kW()` (+3 keys: `folderWorktrees`, `folderWorktreesRemote`, placeholder `iosSimulatorDuo`), post-processor `Cmr` -> `$pr`, production gate `hH()` -> `_W()`, merger `wmr(e)` -> `emr(e)` (25 -> 26 override keys: +`iosSimulatorDuo`, inert because `XU()` is hardcoded false), Zod schema `Eit` -> `Mrt` (120 -> 123). GrowthBook readers `Oy`/`ky`/`Dy`/`Py`/`Cy`/`wy`/`Ty`/`Ny` -> `Fy`/`Iy`/`Py`/`Hy`/`Oy`/`ky`/`Ay`/`Vy`, `readBooleanFeature` `CNt` -> `Ly`; setter `tNt` -> `bMt` (store `dy`). 3p rule tables `v0t`+`y0t` -> `S0t`+`C0t` (136 -> 145). Flags: +34 store-consulted, -1 (`1548082979`); template 482 -> 515 (`CATALOG_EXPECTED` was still 450, the v2.19675.1 count; now 515). Deployment keys 179 -> 183 (+4). enable_local_agent_mode: all anchors match once, no edit. |
| v2.26454.0 | `DH()` (chunk `index.chunk-NdV98byZ.js`) | `wmr(e)`, anchor `return{...DH(),...te}}` | `hH()` | **Bump v2.19675.1 -> v2.26454.0 (re-minify; 264 -> 289 `index.chunk-*` files).** Registry `FU()` -> `DH()` (+10 keys: `ccdMcpTurnOnSshHost`, `ccdSshStartsWithoutBlockedPlugins`, `terminalShellReported`, `copperLarkA`-`D`, plus placeholders for `humbleSky`, `mcpFinishInApp`, `trayIcon`), post-processor `Rir` -> `Cmr`, production gate `CU()` -> `hH()`, merger `zir(e)` -> `wmr(e)` (22 -> 25 override keys, incl. the Linux-aware Wayland tray-host probe `trayIcon`), Zod schema `Ntt` -> `Eit` (110 -> 120). GrowthBook readers `jb`/`Mb`/`Ab`/`Lb`/`Eb`/`Db`/`Ob`/`Ib` -> `Oy`/`ky`/`Dy`/`Py`/`Cy`/`wy`/`Ty`/`Ny`; new export `backgroundRefreshSpread`; setter `tNt` (store `uy`). 3p rule tables `XJt`+`ZJt` -> `v0t`+`y0t` (136 entries). Flags: +34 store-consulted, -2 (`2683764500`, `2685067074`); template 450 -> 482. Deployment keys 176 -> 179 (+3). enable_local_agent_mode: all anchors match once, no edit. |
| v2.19675.1 | `FU()` (chunk `index.chunk-D8Nq_uL4.js`) | `wir(e)`, anchor `return{...FU(),...T}}` | `CU()` | **Bump v2.9939.4 -> v2.19675.1 (re-minify; 234 -> 264 `index.chunk-*` files). Audited against v2.9939.4, which was auto-released without an audit, and against the v2.7032.0 template.** Registry `OU()` -> `FU()` (99 -> 111 keys, incl. the Linux-aware `computerUsePerAppAccess`, `computerUseRollout` and a static-unsupported `chromeExtensionInstall`), post-processor `C4n` -> `Rir`, production gate `CU()`, merger `a4n(e)` -> `wir(e)` (19 -> 22 override keys: +`epitaxyMcpAppPane`, +`nestedArchiveKeepsFamily`, +`sableOtter`). GrowthBook readers `jb` / `Mb` / `Ab` / `Lb` / `Eb` / `Db` / `Ob` / `Ib`; two new exports `readBooleanFeature`, `getLastGrowthBookNetworkFetchAtMs`. 3p defaults maps and remote-allowed set folded into one rule table `XJt` (136 entries). Flags: +66 templated (23 present since v2.9939.4, 43 new; `3676943315` is upstream's own Linux Computer Use gate), -3 (`1800160441`, `3183093548`, `4217215889`); template 387 -> 450. Deployment keys 178 -> 176 (+6, -8 retired `selfHosted*` / `deviceToolsEnabled`). |
| v2.7032.0 | `wH()` (chunk `index.chunk-CxyX_nIQ.js`) | `qYn(e)`, anchor `return{...wH(),...v}}` | `pH()` | **Bump v2.2553.1 -> v2.7032.0 (re-minify; 199 -> 214 `index.chunk-*` files, single family, double-quoted literals).** Registry `TV()` -> `wH()`, yukonSilver hoist `nBn()` -> `YJn()`, maturity post-processor `ZBn()` -> `KYn()` (beta list `OLn` -> `hKn`, still just `surfaceTogglesPreview`), supported const `gV` -> `hH`, production gate `mV()` -> `pH()`, 5s-delay helper `DV` -> `EH`, yukon+delay helper `NBn` -> `DYn`, async merger `QBn(e)` -> `qYn(e)` (same 17 override keys). Static registry 89 -> 95 (+6: `keepAwake`, `conversationFolderGrants`, `inlinePastes`, `sideSessionOfferCloudStart`, `mcpScheduledTaskAlwaysAllow`, `mcpScheduledTaskApprovalLifetime`; none platform-gated); Zod schema `e8e` -> `$5e`, 90 -> 96 keys. GrowthBook chunk `index.chunk-BHnyA0sz.js` -> `index.chunk-CxyX_nIQ.js`; readers `fx`/`.bI` -> `Ox`/`.ez` (boolean), `px`/`.xI` -> `kx`/`.tz`, `dx`/`._I` -> `Dx`/`.ZR`, `vx`/`.vI` -> `Px`/`.QR`, `ax`/`.TI` -> `xx`/`.az`, `ox`/`.wI` -> `Sx`/`.iz`, `sx` -> `Cx` (peek), `_x` -> `Nx` (network-fetch listener); features-store setter `cTt` -> `jDt` (store `Vb` -> `rx`, tag `Hb` -> `ix`, transform `rTt` -> `EDt`). Flags: +33 store-consulted, +4 defaults-map-only, -5 templated, -1 never-templated; template 359 -> 387. Deployment-key schema 171 -> 178 (+8, -1), catalog updated. enable_local_agent_mode: Patch 3n retired (assert-only, `resolveSshControllerForMcp` is now the gate-free module function `My(e)`), `EXPECTED_PATCHES` 7 -> 6; all other anchors match once. |
| v2.2553.0 | `TV()` (chunk `index.chunk-BHnyA0sz.js`) | `QBn(e)`, anchor `return{...TV(),...v}}` | `mV()` | **Bump v1.49585.0 -> v2.2553.0 (re-minify + the 2.x line; 155 -> 199 `index.chunk-*` files, single family, double-quoted literals).** Registry `Jz()` -> `TV()`, yukonSilver hoist `MEn()` -> `nBn()`, maturity post-processor `bDn()` -> `ZBn()` (beta list `Ewn` -> `OLn`, still just `surfaceTogglesPreview`), supported const `Hz` -> `gV`, production gate `Vz()` -> `mV()`, 5s-delay helper `Yz` -> `DV`, yukon+delay helper `sDn` -> `NBn`, async merger `xDn(e)` -> `QBn(e)`. Merger override object 13 -> 17 keys: +`telescopeBridge` (`2864556627`), +`coworkCopperHeron` (`2661075028`, behind watch-record so inert on Linux), +`ccdConnectorTools` (`4036648294`, not-3p), +`chillingSlothSshPuttyKeyConversion` (no flag); one destructured slot (`f` = `FBn()`) is now dead. Static registry 73 -> 89 (+16, -0); Zod schema `C1e` -> `e8e`, 74 -> 90 keys. iOS/Android simulator entries left the production gate. GrowthBook chunk `index.chunk-EgDgo76G.js` -> `index.chunk-BHnyA0sz.js`; readers `Jx`/`.pk` -> `fx`/`.bI` (boolean), `Yx`/`.mk` -> `px`/`.xI`, `qx`/`.uk` -> `dx`/`._I`, `Qx`/`.dk` -> `vx`/`.vI`, `Wx`/`._k` -> `ax`/`.TI`, `Gx`/`.gk` -> `ox`/`.wI`, `gyt` -> `sx` (peek), `Tyt` -> `_x` (network-fetch listener); features-store setter `nyt` -> `cTt` (store `jx` -> `Vb`, tag `Mx` -> `Hb`, transform `Zvt` -> `rTt`). Flags: +69 store-consulted, +8 defaults-map-only, +1 allowed-keys-only, -9 templated, -8 never-templated; template 299 -> 359. Deployment-key schema 143 -> 171 (+28, -0), catalog updated. enable_local_agent_mode: all 7 anchors match once, no edit. |
| v1.49585.0 | `Jz()` (chunk `index.chunk-EgDgo76G.js`) | `xDn(e)`, anchor `return{...Jz(),...m}}` | `Vz()` | **Bump v1.46388.2 -> v1.49585.0 (re-minify; 158 -> 155 `index.chunk-*` files, single family, double-quoted literals).** Registry `OB()` -> `Jz()`, yukonSilver hoist `cSn()` -> `MEn()`, maturity post-processor `USn()` -> `bDn()` (beta list `fbn` -> `Ewn`, still just `surfaceTogglesPreview`), supported const `CB` -> `Hz`, production gate `SB()` -> `Vz()`, 5s-delay helper `kB` -> `Yz`, yukon+delay helper `jSn` -> `sDn`, async merger `WSn(e)` -> `xDn(e)`. Merger override object unchanged (13 keys, same composition); `computerUseAppScoped` slot now `pDn()` (waits for a network fetch up to 3s before probing `uDn()`, still macOS 15+ only). Static registry 71 -> 73 (+`coworkScheduledTaskRepoint`, +`localSessionsWithoutGit`, both static `Hz`); Zod schema `N$e` -> `C1e` 72 -> 74 keys, now in the registry chunk. GrowthBook chunk `index.chunk-DrnJEXHK.js` -> `index.chunk-EgDgo76G.js`; readers `wS`/`.aD` -> `Jx`/`.pk` (boolean), `TS`/`.oD` -> `Yx`/`.mk`, `CS`/`.nD` -> `qx`/`.uk`, `OS`/`.rD` -> `Qx`/`.dk`, `vS`/`.lD` -> `Wx`/`._k`, `yS`/`.cD` -> `Gx`/`.gk`, `rvt` -> `gyt` (peek), `uvt` -> `Tyt` (network-fetch listener); features-store setter `G_t` -> `nyt` (store `eS` -> `jx`, tag `tS` -> `Mx`, transform `B_t` -> `Zvt`). Flags: +8 store-consulted (`30891128`, `946844604`, `1550954491`, `1986048577`, `2595385640`, `3076393065`, `3576697941`, `3634338308` - the last is a server kill-switch that latches Cowork local tasks OFF), -3 defaults-map-only (`2079084046`, `2129861473`, `3635490728`); template 291 -> 299. Deployment-key schema unchanged at 143. enable_local_agent_mode: all 7 anchors match once, no edit. |
| v1.46388.2 | `OB()` (chunk `index.chunk-DrnJEXHK.js`) | `WSn(e)`, anchor `return{...OB(),...m}}` | `SB()` | **Bump v1.40609.0 -> v1.46388.2 (re-minify; `.vite/build` chunk families 85+52 -> 158+0 - the `index2.chunk-*` family is gone, everything is `index.chunk-*` again; the minifier emits plain double-quoted string literals again instead of backticks).** Registry `iB()` -> `OB()`, yukonSilver hoist `usn()` -> `cSn()`, maturity post-processor `Hsn()` -> `USn()` (beta list `Ian` -> `fbn`, still just `surfaceTogglesPreview`), supported const `tB` -> `CB`, production gate `eB()` -> `SB()`, 5s-delay helper `aB` -> `kB`, yukon+delay helper `Asn` -> `jSn`, async merger `oB(e)` -> `WSn(e)`. Merger override object stays 13 keys but swaps two: `epitaxyMcpApps` (now static `CB`, flag `3516166472` deleted) and `chillingSlothSshWorktreeLocation` (now static `Ixn()`, flag `1315974108` deleted) out; `sideSessions` (`kB(()=>wS("2371478310"))`) and `wslForkSession` (`kB(_bn)` -> `wS("3724674924")`) in. Static registry 64 -> 71 (+`codeSessionKeepAwake`, `computerUseComplianceGate`, `popoutTitleBarOverlay`, `multiAccount`, `sessionMentions`, `sideSessions`, `wslForkSession`); Zod schema `N$e` 65 -> 72 keys. GrowthBook chunk `index.chunk-Ci77nY41.js` -> `index.chunk-DrnJEXHK.js`; readers `HS`/`.yC` -> `wS`/`.aD` (boolean), `US`/`.bC` -> `TS`/`.oD`, `VS`/`.gC` -> `CS`/`.nD`, `KS`/`._C` -> `OS`/`.rD`, `IS`/`.CC` -> `vS`/`.lD`, `LS`/`.SC` -> `yS`/`.cD`; features-store setter `ldt` -> `G_t` (store `vS` -> `eS`, tag `yS` -> `tS`, transform `idt` -> `B_t`). Flags: +53 store-consulted, -9 (`1032963206`, `1315974108`, `1598976391`, `2039376689`, `2724639973`, `3246569822`, `3326082604`, `3431784271`, `3516166472`); template 225 -> 291 including the 25 uncatalogued v1.40609.0 arrivals and the 3 v1.40609.0 removals. Deployment-key schema 120 -> 143 (`js/extra_settings_main.js` catalog 117 -> 143). enable_local_agent_mode: all 7 anchors match once, no edit. |
| v1.40609.0 | `iB()` (chunk `index.chunk-Ci77nY41.js`) | `oB(e)`, anchor ``return{...iB(),...p}}`` | `eB()` | **Bump v1.37937.0 -> v1.40609.0 (auto-released, audited retroactively with the v1.46388.2 bump; re-minify; chunk families 75+52 -> 85+52).** Registry `fB()` -> `iB()`, yukonSilver hoist `f3t()` -> `usn()`, post-processor `U3t()` -> `Hsn()` (beta list `f2t` -> `Ian`), supported const `lB` -> `tB`, gate `cB()` -> `eB()`, 5s-delay helper `pB` -> `aB`, merger `mB(e)` -> `oB(e)` (13 overrides, unchanged composition). Registry 62 -> 64 (+`spawnTaskInFlightIds`, `rubberDuck`, `popoutZoom`; -`builtinMcpPresets`); schema 63 -> 65. Readers `Xw`/`.Gx` -> `HS`/`.yC`, `Zw`/`.Kx` -> `US`/`.bC`, `Yw`/`.Hx` -> `VS`/`.gC`, `nT`/`.Ux` -> `KS`/`._C`, `Hw`/`.Yx` -> `IS`/`.CC`, `Uw`/`.Jx` -> `LS`/`.SC`; store setter `Dat` -> `ldt` (store `yw` -> `vS`, tag `bw` -> `yS`, transform `Cat` -> `idt`). Flags: +25 store-consulted (folder-access card/classifier pair `49458538`/`733405693` replacing `1421481645`, SSH/bridge kill-switch family, plugin sync module gates), -3 (`1030142136`, `1072565585`, `1421481645`). Deployment-key schema 117 -> 120. |
| v1.37937.0 | `fB()` (chunk `index.chunk-DkKx6nb2.js`) | `mB(e)`, anchor `return{...fB(),...p}}` | `cB()` | **Bump v1.34493.1 -> v1.37937.0 (re-minify; `.vite/build` chunk families 74+48 -> 75+52 files).** Registry `uR()` -> `fB()`, yukonSilver hoist `tZt()` -> `f3t()`, maturity post-processor `CZt()` -> `U3t()` (beta list `NYt` -> `f2t`, still just `surfaceTogglesPreview`), supported const `cR` -> `lB`, production gate `sR()` -> `cB()`, 5s-delay helper `dR` -> `pB`, yukon+delay helper `xZt` -> `j3t`. **The async merger is now parameterized** - `async function mB(e)`, where `e?.primeManagedPreviewPolicy` drives one extra non-destructured `Promise.all` slot. GrowthBook readers: boolean `Xw`/`.Gx`, boolean-with-default `Zw`/`.Kx`, value-with-default `Yw`/`.Hx`, keyed config `nT`/`.Ux`, listener `Hw`/`.Yx`; **3 new exports** - `peekFeatureGate` (`Pat`), `onGrowthBookNetworkFetch` (`tT`), `withGateRefresh` (`Vw`). Features-store setter `Fit` -> **`Dat(e,t){bw=t;let n=yw;yw=Cat(e);...}`** (store `yw`, source tag `bw`, transform `Cat`; the `"[growthbook] loaded %d features (%d changed)"` log-string anchor held). **Registry/schema: +4 / -1** - added `chillingSlothSshWorktreeLocation` (async override, flag `1315974108`), `sessionFolderFileAccess`, `spawnTaskPendingPop` (both always-supported, no gate) and `violinBowHomeSettings` (hardcoded unavailable); removed `parkaMeetings` (was dev-gated + macOS-13+, already inert on Linux). Static registry 59 -> 62, Zod schema `dqe` 60 -> 63 keys (still `.partial()`), merger overrides 10 -> 13. `bootstrapConfig` left the production gate; `surfaceTogglesPreview` entered it. **GrowthBook delta: +23 / -1** - 23 new store-consulted IDs (see the v1.37937.0 catalog section) plus 7 defaults-map-only; `3673327456` removed along with the entire host-tiered VM memory sizing mechanism. Template 203 -> 225. **enable_local_agent_mode applied clean** - all anchors single-match, all 6 override keys present in registry and schema; no patch edit. |
| v1.34493.1 | `uR()` (chunk `index.chunk-RiH_RK8u.js`) | `wZt`, anchor `return{...uR(),...l}}` | `sR()` | **Bump v1.32885.1 -> v1.34493.1 (re-minify; `.vite/build` chunk families 74+39 -> 74+48 files).** Registry `RH()` -> `uR()`, yukonSilver hoist `V2t()` -> `tZt()`, maturity post-processor `l4t()` -> `CZt()` (beta list `P0t` -> `NYt`, now a single entry `` [`surfaceTogglesPreview`] ``), async merger `u4t` -> `wZt`, production gate `IH()` -> `sR()` (shape unchanged), supported constant `LH` -> `cR`, yukonSilver-gated helper `s4t` -> `xZt`, delayed probe `zH` -> `dR`. **Features-store setter `Mit` -> `Fit(e,t){OS=t;let n=DS;DS=jit(e);...}`** (store `DS`, source tag `OS`; dirty flag REMOVED, stored map now runs through the deployment-mode hardcoded filter `jit(e)` inside the setter - `add_growthbook_overrides` was re-fitted to wrap the transform CALL instead of the raw parameter; log-string anchor held). Registry, merger, store and reader exports all in `index.chunk-RiH_RK8u.js`. Readers: bare `Iw`->**`XS`**, `Fw`->**`YS`**, `zw`->**`eC`**, `Aw`->**`WS`**, `Uit`->**`Yit`**, areFeaturesLoaded `Ew`->**`BS`**, observeFeatureGate `jw`->**`GS`**; dotted `.Ey`/`.Cy`/`.wy`/`.ky` -> **`.Sb`/`.yb`/`.bb`/`.Eb`** (isFeatureEnabledWithDefault dotted **`.Cb`** - new, observeFeatureGate dotted **`.Tb`**). **Registry/schema: +2 features** - `violinBow` (static unavailable + merger override `dR(UYt)` with `UYt(){return!1}`, i.e. hardcoded off everywhere) and `coworkThinkingInSend` (static always-supported, no gate); nothing removed. Static registry 57 -> 59; Zod schema 58 -> 60 keys, still `.partial()`. Merger 9 -> 10 overrides. **GrowthBook delta: +14 / -2** - new store-consulted: `36693946`, `40173473` (CU gate-reconcile listener + win32 CU sub-gate), `657187776` (transcript-lease disable), `816856638` (SSH daemon upgrade-deferral disable), `885442848` (hosted-Chrome-bridge first_party), `1710585411` (office-bridge trigger-context suppression), `1904135164` (plugin download moveExistingAside, default ON), `2048589233` (thinkingSummaryOnDemand, default ON), `2806360886` (folder-access kill-switch), `2864556627` (Artifact host-tools capability), `3093186863`/`4114957886` (SSH reattach kill-switch + default), `3183093548` (plugin scan-hidden stubs, default ON); plus defaults-map-only `2722545484` (not templated). Removed: `235864698` (boot-window disable latch) and defaults-map-only `1420323440`. Template 191 -> 203 (`CATALOG_EXPECTED` bumped). **enable_local_agent_mode: no edit needed** - all 7 anchors matched, one match each; all 6 Patch 3 override keys present in the 59-entry registry and 60-key schema; CU chicago family (`2486083521` as `YWt`, `1291166712` as `GI`, `1346958739`) and buddy `2358734848` intact. |
| v1.32885.1 | `RH()` (chunk `index.chunk-CdfeLm1B.js`) | `u4t`, anchor `return{...RH(),...c}}` | `IH()` | **Bump v1.32352.1 -> v1.32885.1 (re-minify; `.vite/build` chunk families 74+38 -> 74+39 files).** Registry `JB()` -> `RH()` - the maturity post-processor is now called INLINE (`function RH(){let e=V2t();return l4t({launch:LH,...})}`, beta list `P0t`; yukonSilver hoist `e9t()` -> `V2t()`), post-processor `S9t()` -> `l4t()`, async merger `C9t` -> `u4t`, production gate `KB()` -> `IH(e){return o.app.isPackaged?{status:\`unavailable\`}:e()}`, supported constant `qB` -> `LH`. Features-store setter `qct` -> **`Mit(e){let t=gw;gw=e,_w=!0;...}`** (store `gw`, dirty `_w`; log-string anchor held, `add_growthbook_overrides` matched clean). Registry, merger, store and reader exports all in `index.chunk-CdfeLm1B.js`. Readers: bare `KE`->**`Iw`**, `GE`->**`Fw`**, `XE`->**`zw`**, `RE`->**`Aw`**, `$ct`->**`Uit`**, areFeaturesLoaded `PE`->**`Ew`**, observeFeatureGate `zE`->**`jw`**; dotted `.ty`/`.Qv`/`.$v`/`.iy` -> **`.Ey`/`.Cy`/`.wy`/`.ky`** (observeFeatureGate dotted `.Oy`). **Registry/schema: +1 feature `coworkSeededSummon`** (static always-supported `LH`, no gate, no flag), **-1 `bootPlaceholder`** (v1.30096.1 stub removed); Zod schema 57 -> 58 keys, still `.partial()`. Merger unchanged at 9 overrides (`ccdGitEngine`+`sessionPrOwnership` still share flag `959099749`, now via `zH(SH)`; helpers `YB`->`zH`, yukonSilver-gated `s4t`). **GrowthBook delta: +3 / -1** - `751369921` RENAMES `3001783682` (hybrid-detect latch, identical `PI(id,\`hybridDetectLatched\`,cb)` site), `2099281725` (ssh-launch-preconnect gate w/ failure backoff), `1477483922` (CCD gated-SDK-snapshot staleness list `qt`, observed via `.Oy`; snapshot gained a `chipLevel` field). Template 189 -> 191 (`CATALOG_EXPECTED` bumped). **enable_local_agent_mode: all 7 anchors present, one match each** (Patch 1 = `W2t` quietPenguin only; merger anchor unique); all 6 Patch 3 keys in registry + schema; no edit needed. |
| v1.32352.1 | `JB()` (chunk `index.chunk-BFWQf1ai.js`) | `C9t`, anchor `return{...JB(),...c}}` | `KB()` | **Bump v1.30096.1 -> v1.32352.1 (re-minify; chunk families 74+30 -> 74+38 files).** Registry `$V()` -> `JB()` (now hoists the yukonSilver status once: `let e=e9t()`), post-processor `u$t()` -> `S9t()`, async merger `nH` -> `C9t`, production gate `YV()` -> `KB(e){return o.app.isPackaged?{status:\`unavailable\`}:e()}`, supported constant `XV` -> `qB`. Features-store setter `KMt` -> **`qct(e){let t=bE;bE=e,xE=!0;...}`** (store `bE`, dirty `xE`; log-string anchor held, `add_growthbook_overrides` matched clean). Registry, merger, store and reader exports all in `index.chunk-BFWQf1ai.js`. Readers: bare boolean `AI` -> **`KE`**, value-with-default `kI` -> **`GE`**, keyed `NI` -> **`XE`**, listener `wI` -> **`RE`**; dotted `.Qu`/`.Yu`/`.Xu`/`.td` -> **`.ty`/`.Qv`/`.$v`/`.iy`**; NEW exports `isFeatureEnabledWithDefault` (**`$ct(id,dflt)`**), `isGrowthBookFreshForCurrentAccount`, `onGrowthBookFreshChange`. **Registry/schema: +1 feature `sessionPrOwnership`** (static unavailable + async override SHARING ccdGitEngine's slot: `ccdGitEngine:s,sessionPrOwnership:s`, both gated by flag `959099749` via `YB(jB)`); merger 8 -> 9 override keys; Zod schema 56 -> 57 keys, still `.partial()`. **GrowthBook delta: +21 / -0** - rc-serve renderer heap-report trio (`1183214304`/`3764441751`/`1410651677` value), SSH transport pair (`291584251` force-ssh2 kill-switch, `3946462706` default-to-OpenSSH), device-registry server-time pair (`1310358601`/`2214981414`), remote-tools-device pair (`732695530`, `2216766246` interval value) + bridge URL shape (`3640318556`), local MCP manager pair (`3018088575` default-ON via `$ct`, `3961433847`), browser-tools mouse-guard kill-switch (`1278239935`), quit-interrupt resume gate (`1743527783`), worktree checkout-mode value (`1754160972`), stable-device-id session seeding (`2220415149`), boot-window disable latch (`235864698` -> `mainViewBootWindowDisabled` pref), EventLogging flush-interval listener (`2654621331`), born-hidden watchdog kill-switch (`3326082604`), Cowork VM `sizedToHost` memory sizing (`3673327456`), PreviewOriginPolicy disable (`919579692`). Nothing removed - but the minifier now emits large numeric object keys UNQUOTED, so a quoted-literal-only sweep falsely reports the 16 3p-defaults-map-only IDs as removed; sweep `[,{(]\d{6,10}:` keys too. Template 168 -> 189 (`CATALOG_EXPECTED` bumped). **enable_local_agent_mode: all 7 anchors present, one match each** (Patch 1 = `r9t` quietPenguin only; merger anchor unique); all 6 Patch 3 keys in registry + schema; no edit needed. |
| v1.30096.1 | `$V()` (was `X()`; now in the `index.chunk-*` family) | `nH`, anchor `return{...$V(),...c}}` | `YV()` | **Bump v1.28929.0 -> v1.30096.1 (re-minify + a chunking change: the `index*.chunk-*` families shrank 209+130 -> 74+30 files at the same ~20 MB total, so a lot of code moved between chunks — the static registry moved from `index2.chunk-*` into `index.chunk-*`).** Registry `X()` -> `$V()`, post-processor `Ue()` -> `u$t()`, async merger `We` -> `nH`, production gate -> `YV(e){return o.app.isPackaged?{status:"unavailable"}:e()}`. Features-store setter `Gk` -> **`KMt(e){let t=dI;dI=e,fI=!0;...}`** (store `dI`, dirty `fI`, chunk `index.chunk-BzNP_oYx.js`; the `"[growthbook] loaded %d features (%d changed)"` log-string anchor held, so `add_growthbook_overrides` matched clean). **The GrowthBook chunk now exports readers under readable names** (`e.r({areFeaturesLoaded:()=>$Mt,getFeatureValue:()=>kI,getParsedFeatureValueForKey:()=>NI,isFeatureEnabled:()=>AI,onFeatureChange:()=>wI,observeFeatureGate:()=>TI,waitForGrowthBookReady:()=>xI,...})`), so the reader identity is greppable without guessing: boolean `AI(id)` / dotted `.Yt` -> **`.Qu`**, value-with-default `kI(id,dflt)` / `.Gt` -> **`.Yu`**, keyed config value `NI(id,key,dflt,zodType)` / `.Kt` -> **`.Xu`**, listener `wI(id,cb)` / `.Qt`,`.$t` -> **`.td`**. **Registry/schema: +1 feature** — `bootPlaceholder` (static, hardcoded `{status:"unsupported", reason:"Boot placeholder not built in"}`; no flag, no platform gate); Zod schema 55 -> 56 keys, still `.partial()`. Merger unchanged at 8 overrides (`louderPenguin`, `coworkKappa` `123929380`, `coworkArtifacts` `2940196192`, `coworkAutoModeAlwaysAllowOverride` `4200321681`, `epitaxyMcpApps` `3516166472`, `coworkWatchRecord`, `coworkWatchers`, `ccdGitEngine`). **GrowthBook delta: +2 / -0** — `1942337209` (local MCP client protocol version-negotiation kill-switch) and `3671534883` (3p deployment-defaults-map entry only, never read in the main process — not templated, consistent with the other defaults-map-only IDs). Nothing removed: all 167 previously catalogued IDs are still present. Template 167 -> 168 (`CATALOG_EXPECTED` bumped to match). **enable_local_agent_mode: all 7 anchors present** and applied clean without a pattern fix; the only edit was dropping the vestigial `chillingSlothPool` override key (feature gone since v1.28929.0), so Patch 3 now injects 6 keys. **Caveat for future audits:** the orchestrator stages `index*.chunk-*`, i.e. BOTH chunk families — an audit concat built from `index.chunk-*` alone silently misses whatever currently lives in `index2.chunk-*` and produces a bogus added/removed flag diff. |
| v1.28929.0 | `X()` (name held; chunk `index2.chunk-C6fzqxmc.js`) | `We`, anchor `return{...X(),...l}}` (held) | - | **Bump v1.26832.0 -> v1.28929.0 (re-minify on the backtick minifier; chunk hashes rolled).** Features-store setter now `Gk(e){let t=xk;xk=e,Sk=!0;...}` (was `tS`/`Mx`/`Nx`; log-string anchor held), boolean reader `.Zt` -> `.Yt`, with-default `.qt` -> `.Gt`, keyed value `.Kt`, listeners `.Qt`/`.$t`. **Registry/schema: -3 features** (`chillingSlothPool` - flag `1992087837` survives as the worktree warm-pool gate; `deterministicCreatePr` - also lost its merger slot; `chorusIn3p`) **+2** (`ccdGitEngine` static-unavailable + async override via NEW-to-catalog flag `959099749`; `sshAttachmentTransport` always supported); Zod schema 56 -> 55 keys. Merger still 8 overrides - `deterministicCreatePr` slot became `ccdGitEngine`. **Doc correction:** the v1.26832.0 bundle already had 8 merger overrides (incl. `coworkAutoModeAlwaysAllowOverride` `4200321681`, `coworkWatchers`) and `launch` already static - the prior row's "6 overrides incl. launch" description was stale. **GrowthBook delta: +7 / -6** - added `1072565585` (newChatPageLaunchGate latch), `1346958739` (chicago macOS version floor, value), `3001783682` (hybrid account detection), `3424551112` (autoMode permission rule sets into session opts), `3448679706` (session-config gate, RENAMES `130970054`), `3547093683` (remote-tools JIT poll minutes, value), `721728391` (inference routing via org policy backend); removed `1129583249`, `115713051`, `130970054` (-> `3448679706`), `1311049725`, `2349950458`, `2678393595` (superseded by coworkWatchers). Template refresh: -8 (4 removed + 4 stale-since-v1.26832.0: `1953041099`, `2438134137`, `2976814254`, `3214976288`) +30 (7 new + 23 newly catalogued hoisted-const flags) = 145 -> 167; `CATALOG_EXPECTED` 134 -> 167 (had been stale since the v1.26832.0 refresh - runtime drift diag was firing). enable_local_agent_mode: all 7 anchors present (quietPenguin gate x1, yukonSilver linux->unix guard, merger anchor, SSH resolver guard, prefs defaults x1, unspoofed header) - `chillingSlothPool` override key now vestigial-but-harmless (non-strict zod, verified). CU: platform Set + chicago family intact (`2486083521` x2, hoisted; chicago enable reads chicago_config `1291166712.enabled`, default false); buddy `2358734848` x1. NO native Linux CU executor. |
| v1.26832.0 | `X()` (module-scoped) | merger anchor `return{...X(),...l}}` | - | **Bump v1.24012.11 -> v1.26832.0 (MINIFIER/BUNDLER SWITCH; issue #218).** Not a normal re-minify: string literals became BACKTICK template literals (`` platform===`darwin` ``, log strings `` `[growthbook] loaded %d features (%d changed)` ``), `const`->`let`, no `"use strict"` prologue, second chunk family `index2.chunk-*.js` (orchestrator stages both). All flag-anchored patterns re-fitted quote-tolerant (`` ["`] ``). Features-store **setter now `tS(e){let t=Mx;Mx=e,Nx=!0;...}`** (store `Mx`, dirty `Nx`; log-string anchor held). Flag readers are now dotted module-qualified calls: boolean `X.Zt(id)`, with-default `X.qt(id,dflt)`, variant `X.Jt(id,...)`. Static registry still leads `artifactsPane:`/`nativeQuickEntry:` (zod shape `pa=t.b({...})`). **GrowthBook delta: +14 / -4** store-consulted flags - added `262787483` (OTLP content-capture merge), `850702611` (turn restage), `959099749` (startup probe batch), `1032963206`/`2039376689` (CliGovernor throttle/pressure-eviction), `1221293892` (renderer crash-loop watchdog, app.exit after 20 crashes/60s), `2678393595` (git-status impl switch), `3046457088` (cowork taskRunFinished permission routing), `3123045134` (resolveCloudBranch), `3414805749` (worktree sweep skip), `3436441689` (file-access prompt admin policy), `3990395613` (branch-deltas co-gate), `4185841952` (work-session group summary config, value flag), `4202409342` (tool gate w/ mdmAutoModeDisabled); removed `1076115445`, `2246535838` (local: MCP prefix), `3602524236` (isOpenInDefaultAppEnabled preview), `4274871493` (pluginEnabledState). Template 134 -> 144. CU platform Set still `new Set([`darwin`,`win32`])` x1 - NO native Linux CU executor. Capability map `status:unavailable` unchanged at 36. No feature upstreamed, no patch removed (45 held). |
| v1.21459.0 | `Ku()` (name held) | `Uae` (held) | - | **Bump v1.20186.1 -> v1.21459.0 (full re-minify; code-split grew 82 -> 85 chunks).** Mechanical bump for flags. Key rename: features-store **setter `hTt` -> `HVe`** (store var `lf` -> `Ys`, dirty flag `CS`; still anchored by the log string `"[growthbook] loaded %d features (%d changed)"` so `add_growthbook_overrides` matched clean), flag reader `At()` -> `ht()` (small-chunk alias `isFeatureEnabled()` unchanged). Merger override object still 6 keys. **GrowthBook delta: +10 / -0** store-consulted flags — added `1061122496` (worktree destroy), `1129583249` (branch-switch conflict), `1480778051` (render_rss_bytes telemetry suppression), `1924247864` (device-registry gate), `1953041099` (skill text override, value flag), `2745857735` (LAM home-directories folder access), `2961849615` (revive CCD after relogin), `3214976288` ("morning" prompt), `3431784271` (plugin backfill prune), `3976799455` (away-recap) — all added to the overrides template (124 -> 134); none removed; `2486083521` (CU chicago) read one extra time but stays patch-forced (excluded from template). enable_local_agent_mode: NO gaps — all 7 anchors verified, merger anchor `return{...Ku(),...s}}` present, forced/guarded IDs intact (`2486083521` x2, `2358734848` x1). Computer Use still `new Set(["darwin","win32"])` x1 — upstream ships NO native Linux CU executor. Capability map unchanged. **Feature upstreamed:** `fix_cli_governor_memavailable` **removed** — Anthropic added native `LinuxAvailableMemoryRatioReader` reading `/proc/meminfo` MemAvailable (closes #128 natively), so nothing left to inject. Same-day policy change retired all pure assert-only guards: also removed `fix_enterprise_config_linux`, `fix_enterprise_config_linux_pre`, `fix_native_frame_renderer` (41 -> 37 patches). Only active patch touched: `fix_computer_use_linux` 13e re-fitted (open_application description reworded; Linux allowlist ternary re-anchored). agent-sdk 0.3.205 -> 0.3.209. |
| v1.20186.1 | `Ku()` | `Uae` | - | **Bump v1.19367.0 -> v1.20186.1 (full re-minify; code-split grew ~45 -> 82 chunks).** Function renames (big-chunk namespace): registry `yh()`->`Ku()` (registry now leads with `artifactsPane:` then `nativeQuickEntry:`), async merger `_Be`->`Uae`, flag reader `rt()`->`At()`, chillingSlothFeat getter `Rot()`->`tCe()`; `maturity:"beta"` post-processor list unchanged (`["chatTab","surfaceTogglesPreview","chatCodeExecution"]`, loop var `wZt`). **Merger override object 5 -> 6 keys: new `launch` override** (`Oae()` = `At("2976814254")\|\|!1`, claudePreview/launch-server; already force-ON via enable_local_agent_mode Patch 3j — lands supported on Linux, no new work). **GrowthBook delta: +1 / -1** (added `3602629573` JitlessPolicy process kill-switch; removed `1295378343` gapSurviveEnabled/stdinOffset — dropped from overrides template). enable_local_agent_mode: NO gaps — all anchors verified (darwin-gate fns 4, yukonSilver guard, merger anchor `return{...Ku(),...s}}`, SSH guard, prefs + header-unspoofed), all 17 actively-forced IDs present. Imagine flags: `3444158716` unchanged but reader shape now `X.isFeatureEnabled("...")` member call (fix_imagine Patch B regex widened to dotted callees). `manta=off` literal + `dramatic_shrimp` capability unchanged (issue-186 state holds). Capability map identical at 41 keys (platform-gate audit clean). **Same-day follow-up:** the 12 LAM rollout-bypass flag forces (Patches 3b-3p) and fix_imagine_linux (3444158716/3516166472) were RETIRED - all store-covered, none platform-gated, users opt in via .jsonc growthbookOverrides; enable_local_agent_mode EXPECTED_PATCHES 19 -> 7; remaining forces are only the platform-conditional ones (CU chicago 2486083521, buddy 2358734848) plus Patch 3's capability overrides. |
| v1.19367.0 | `yh()` | `_Be` | `NA()` | **Bump v1.18286.2 -> v1.19367.0: bundle CODE-SPLIT** (index.js -> 773-byte stub + ~45 content-hashed `index.chunk-*.js`; `index.pre.js` grew to 4.5MB and is the package.json `main`). **Minified names are now PER-CHUNK** - the flag reader is `rt()` in the big chunk (`index.chunk-CNXUb5h4.js`-era hash) but `isFeatureEnabled()` in 4 smaller chunks; never assume one canonical name. Function renames (big-chunk namespace): registry `sM()`->`yh()`, async merger `Yue`->`_Be`, dev-gate `LM()`->`NA()` (electron var `sA`->`G`), supported-constant `Ed`->`ul`; helpers `p6e`->`Mot` (yukonSilver-then-flag), `Pue`->`wBe` (epitaxyMcpApps), `wen`->`zvn` (louderPenguin), `Den`->`Vvn` (coworkWatchRecord); gate fns quietPenguin inner `Hvn` (still darwin\|\|win32), computerUse `Wvn()`/checker `I1()`/Set `Zoe` (still `new Set(["darwin","win32"])`), yukonSilver `gBe()`, Gems/GemsCache `Pot()`, chillingSlothFeat+SshShell shared `Rot()`, watchRecord `uQt()` (darwin-only), coworkKappa `Xvn()`, coworkArtifacts `eAn()`, force-ON defaults map `rDr`. **NEW: registry post-processor `tAn()`** stamps `maturity:"beta"` on supported `mvn=["chatTab","surfaceTogglesPreview","chatCodeExecution"]` (cosmetic). **+1 static feature `coworkScheduledTaskProjects`** (always supported `ul`, in Zod schema) -> 42 schema keys; none removed. Merger shape unchanged (5 overrides + 6th `ct().overlayApplied()` slot). **GrowthBook delta: +3 / -0** (`1544796833` session-concurrency value config, `2016258596` device-tool artifact read gate, `416245092` GPU crash-streak marker default-ON); louderPenguin still `4116586025`. All 13 active forced flag IDs have IDENTICAL old-vs-new counts; `1496676413` still absent (reappearance guard holds); imagine IDs `3444158716`/`3516166472`, chicago `2486083521`, spaceMemoryBridge `1197768857` all present at same counts. `manta=off` literal + `dramatic_shrimp` my-access capability unchanged (issue-186 state holds). No new force-ON entries needed. |
| v1.18286.0 | `sM()` | `Yue` | `LM()` | **Bump v1.17377.2 -> v1.18286.0 (full re-minify; v1.17377.x had kept the v1.17282 names).** Function renames: registry `xR()`->`sM()`, async merger `X0A`->`Yue`, flag reader `et()`->`rt()`; helpers `W3e`->`p6e` (yukonSilver-then-flag), `kge`->`Pue` (epitaxyMcpApps), `cZi`->`wen` (louderPenguin), `lZi`->`Den` (coworkWatchRecord). Merger shape unchanged (`n={louderPenguin:A,coworkKappa:e,coworkArtifacts:t,epitaxyMcpApps:r,coworkWatchRecord:i};return{...sM(),...n}`). **GrowthBook delta: +8 / -4.** Added: `17519066` (external-browser URL block), `1972091654` (askClaude device RPC), `2229805612` (remote_control_at_startup default), `2309422447` (mergeMessageBufferIfActive), `2795002549` (Projects OAuth scopes), `3602524236` (isOpenInDefaultAppEnabled file preview), `4034153053` (isEpitaxyPreviewEnabled, gated on native support probe), `4293378213` (device-app tools, inert: `&&!1`). None gates a cowork/code/Linux surface - no forcing needed. Removed: `1496676413` (SSH remote MCP/plugin passthrough -> **unconditional**, no replacement: `createSpawnFunction` lost the flag arg, `resolveSshControllerForMcp` unconditional -> **enable_local_agent_mode Patch 3n deleted**, EXPECTED_PATCHES 20->19 + reappearance guard), `1609612026` (marketplace download/backfill -> unconditional), `1997559319` (onUserDialog refusal fallback -> unconditional), `3792010343` (CCD tool-use summaries dropped; env reads only `66187241`). All 13 remaining forced flag IDs present with healthy counts; Patch 1b yukonSilver guard, 7-key merger override, preferences defaults, and header-unspoofed guard all verified. **CU gate family refactor** (fix_computer_use_linux Patches 6/11/12 re-anchored): old isEnabled/rj pair merged into `wS()` (pref-respecting) / `bue()` (flag `2486083521`-gated, pref-ignoring; flag pre-existing) / `dq()` (stub-mode nudge); `handleToolCall` body extracted into `vgn()` with teach-mode telemetry; wrapper gained an AbortController `setTimeout`. Platform set still `new Set(["darwin","win32"])`. |
| v1.17282.0 | `xR()` | `X0A` | `LM()` | **Bump v1.15962.x -> v1.17282.0 (full re-minify + feature churn).** Function renames: registry `QR()`->`xR()`, async merger fn `HSA`->`X0A`, flag reader `it()`->`et()`; dev-gate `gM()`->`LM()` (`function LM(A){return sA.app.isPackaged?{status:"unavailable"}:A()}`, electron var `aA`->`sA`); supported-constant `AB`->`Ed`. Gate-fn renames: yukonSilver `Uae()`->`Nge()`, yukonSilverGems `T3e()`->`j3e()`, coworkKappa `O6r()`->`BZi()`, coworkArtifacts `x6r()`->`QZi()`, artifactsPane `Fae()`->`vge()`, chillingSlothFeat `y6r()`->`V3e()`. **Registry: +`chillingSlothSshShell` (`V3e()` -> `{status:"supported"}`, no gate; same getter as `chillingSlothFeat`, which lost its darwin/win32 gate), +`coworkWatchRecord` (`yHt()`, darwin-only -> unsupported on Linux; async override in `X0A`), +`spaceMemoryBridge` (`et("1197768857")?Ed:{status:"unavailable"}`, GrowthBook-gated, no platform check); -`markTaskComplete` (REMOVED — gone from registry, merger, Zod schema, and force-ON defaults map).** Async merger now `n={louderPenguin:A,coworkKappa:e,coworkArtifacts:t,epitaxyMcpApps:r,coworkWatchRecord:i};return{...xR(),...n}` (5 overrides; `markTaskComplete:i` slot dropped, `coworkWatchRecord` added; a 6th `Promise.all` slot `pt().overlayApplied()` is consumed separately). **GrowthBook delta:** 7 added (`1197768857` spaceMemoryBridge; `1295378343` `gapSurviveEnabled` value flag, default OFF; `130970054`; `1569828280` binary-asset-fetch gate; `2431502897` model-policy map entry; `3778159589` device-stale-relogin; `629684104` assistant-error-recovery), 5 removed (`1802019210` cowork plugin upload migration; `1985784543`; `3110209724`; `3732274605` markTaskComplete; `4018578026`). **No new force-ON entries needed** — none of the new features is mandatory for Linux, and `coworkWatchRecord` is macOS-only (must NOT be force-enabled on Linux). `enable_local_agent_mode.nim` left unchanged; its `markTaskComplete` override/force-ON (Patch 3e) is now a vestigial no-op targeting the removed feature/flag. |
| v1.15962.0 | `QR()` | `HSA` | `gM()` | **Bump v1.15200.0 -> v1.15962.0 (full re-minify).** Routine re-minify; **no new/removed static features**, merger shape unchanged (`n={louderPenguin:A,coworkKappa:e,coworkArtifacts:t,markTaskComplete:i,epitaxyMcpApps:r};return{...QR(),...n}`, 6-slot `Promise.all` with the 6th `yt().overlayApplied()` as before). Function renames: registry `z_()`->`QR()`, async merger `yDA`->`HSA`, dev-gate `HR()`->`gM()` (`function gM(A){return aA.app.isPackaged?{status:"unavailable"}:A()}`, electron var `aA` unchanged), flag reader `nt()`->`it()` (storage `Zf`->`Ih`). **Cowork (`yukonSilver`) support fn renamed `$oe()`->`Uae()`** (delegate chain + leading `var r,n;` hoist retained - `enable_local_agent_mode.nim` Patch 1b's `nhPatternZce` still matches; Patch 1's sole gate fn is now `M6r()`). **GrowthBook delta:** 4 added (`144158705` LAM remote folder-access consent network call; `3377630395` overlay/window mount toggle; `3531779070` agent-mode `thinking-display:"summarized"` CLI arg; `3555657854` org-scoped plugin-bridge MCP config loading), 1 removed (`2232207471` CLI governor session cap). None of the new flags is darwin/win32-gated or gates a cowork/code/dispatch/skill surface -> no forcing needed, override list unchanged. All 15 forced flag IDs + all 12 merger override feature names still present; `enable_local_agent_mode.nim` all anchors match (24/24 + mainmodule). **3 patches fixed for re-minify drift** (`fix_quick_entry_cli_toggle` focus-branch call gained an arg; `fix_window_bounds` new post-`MAIN_WINDOW` setup call; `fix_cowork_linux` Patch G smol-bin gate wrapped in a GrowthBook-await comma-expr) -> 49 index.js patches, all apply. `.electron-version` stays 42.0.0. |
| v1.15200.0 | `z_()` | `yDA` | `HR()` | **Bump v1.14271.0 -> v1.15200.0 (full re-minify).** Routine re-minify; **no new/removed static features**, merger shape unchanged (`n={louderPenguin:A,coworkKappa:e,coworkArtifacts:t,markTaskComplete:i,epitaxyMcpApps:r};return{...z_(),...n}`). Function renames: registry `D_()`->`z_()`, async merger `PwA`->`yDA` (`const yDA=async()=>{const[A,e,t,i,r]=await Promise.all(...)}`), dev-gate `pR()`->`HR()` (`function HR(A){return aA.app.isPackaged?{status:"unavailable"}:A()}`, electron var `sA`->`aA`), flag reader now `nt()`. **Cowork (`yukonSilver`) support fn renamed `hre()`->`$oe()`** and gained a leading `var r,n;` hoist before the `const A=...` delegate chain - `enable_local_agent_mode.nim` Patch 1b's `nhPatternZce` updated to allow the optional `var <ids>;` (Linux early-return injected before the hoist; vars unused on Linux path, harmless); all 25 sub-patches apply. **GrowthBook delta:** 3 added (`2051751800` Chrome permission-mode `skip_all_permission_checks` resolver gate; `2726556121` SSH file-transfer fast-path *disable* gate - guarded `!nt(...)`; `3982397363` stale-model-clear robustness toggle), 0 removed. None gates a cowork/code/dispatch/skill surface -> no forcing needed, override list unchanged. All 15 forced flag IDs + all 12 merger override feature names still present. **1 patch fixed for re-minify drift** (`enable_local_agent_mode` yukonSilver `var` hoist) + `fix_enterprise_config_linux` ("Enterprise config loaded" log renamed to "Managed config loaded", nested redact arg `yXA(zJ(l))`) -> 52 patches, all apply. Plus a build-script fix: node-pty 1.2.0-beta.13 dropped the `build/Release/` dir for a `prebuilds/` layout, so `build-patched-tarball.sh` now `mkdir -p`s the dest. |
| v1.14271.0 | `D_()` | `PwA` | `pR()` | **Bump v1.13576.4 -> v1.14271.0 (~700 builds, full re-minify).** Routine re-minify; **no new/removed static features**, merger shape unchanged (`n={louderPenguin:A,coworkKappa:e,coworkArtifacts:t,markTaskComplete:i,epitaxyMcpApps:r};return{...D_(),...n}`). Function renames: registry `nR()`->`D_()` (was `sR()` at v1.13576.0; the `.4` build had already re-minified to `nR()`), dev-gate `eM()`->`pR()` (electron var `lA`->`sA`), flag reader `dt()`->`ot()` (storage `Qh`->`Uf`). **GrowthBook delta:** 2 added (`1947305033` gates `create_artifact`/`update_artifact` tools - "...not enabled on this device" + `gate_off` telemetry; `2438134137` Figma/design OAuth `user:design:read user:design:write` scope expansion), 0 removed. Neither new flag is darwin/win32-gated -> no Linux impact, no forcing needed. `enable_local_agent_mode.nim` override list + all 25 sub-patches match unchanged; the patch overrides at the merger level (no embedded Zod schema to revalidate). All 12 merger override feature names still present. **2 patches fixed for re-minify drift** (`fix_cowork_linux` C2 deref-var backreference `r`->`i`; `fix_browser_tools_linux` 3 sub-patches rewritten for a real native-host install refactor) -> 51 patches, all apply. |
| v1.13576.0 | `sR()` | `c0A` | `rM()` | **Major bump v1.12603.1 -> v1.13576.0 (~970 builds, full re-minify).** **2 new static features:** `iosSimulatorH264:rM(GYA)` and `quickEntryGlobalShortcut:g3i()` -> **39 static + `louderPenguin` async-only + 4 other async (`coworkKappa`/`coworkArtifacts`/`markTaskComplete`/`epitaxyMcpApps`) = 44 total**; no features removed. Async merger shape unchanged (`{...sR(),louderPenguin:A,coworkKappa:e,coworkArtifacts:t,markTaskComplete:r,epitaxyMcpApps:i}`). Function renames: registry `aD()`->`sR()`, merger `fSA`->`c0A`, dev-gate `vR()`->`rM()` (`function rM(A){return lA.app.isPackaged?{status:"unavailable"}:A()}`, electron var `cA`->`lA`), flag reader `dt()`->`Ct()`. **Cowork (`yukonSilver`) gate refactored:** registry entry now `yukonSilver:Zce()` where `Zce()` delegates to `Q3i()`/`C3i()` and `C3i()` HARDCODES `const A="win32"` for the VM-bundle arch lookup (`fo.files["win32"][arch]`) - the old `const X=process.platform;if(X!=="darwin"&&X!=="win32")...unsupported_platform` form is GONE. `enable_local_agent_mode.nim` Patch 1b rebased to inject the Linux early-return into `Zce()`'s delegate-chain; all 25 sub-patches apply. **GrowthBook delta vs v1.12603.0 baseline:** 3 added (`1703762832` onModelRefusalFallback retry [already in v1.12603.1], `1985784543` an `isEnabled` gate, `3646818354` `shouldKillOnIdlePause`), 0 removed. `enable_local_agent_mode.nim` 12-flag override list unchanged (none of the new flags is darwin/win32-gated). 7 patches fixed + 1 removed (`fix_office_addin_linux` - its connected-file-detection platform gate was dropped upstream) -> 50->49 patches; all apply. |
|---------|----------------|--------------|---------------|-----------------|
| v1.1.3770 | `Oh()` | `mC()` | `QL()` | louderPenguin async override added, ccdPlugins via Kf() spread |
| v1.1.3918 | `Fd()` | `mP` | `o_e()` | chillingSlothEnterprise moved to static, mP simplified to louderPenguin only, ccdPlugins inlined, chillingSlothLocal unconditional |
| v1.1.4328 | `nh()` | `rO` | `Ebe()` | No structural changes; formatMessage calls now include `id` field; function renames only |
| v1.1.7053 | `Kh()` | `$M` | `Qwe()` | New `floatingAtoll` feature (always unavailable); function renames only; 14 features total |
| v1.1.7464 | `rp()` | `zM` | `$Se()` | No structural changes; Dispatch infrastructure added (separate GrowthBook gates); function renames only |
| v1.1.7714 | `fp()` | `cN` | `r1e()` | New `yukonSilverGemsCache` (15 features); `Jr()`→`Vr()` flag function; logger `T`→`C`; `computer-use-server.js` removed; Quick Entry position-save added; two Linux guards removed upstream |
| v1.1.8359 | `lA()` | `jY` | `Kge()` | New `operon` (Nest) feature (16 features, 2 async overrides); `Vr()`→`Qn()` flag reader; new GrowthBook flags: `1306813456` (operon), `2051942385` (CIC can-use-tool), `720735283` (marketplace migration), `748063099` (VM pipe retry); removed flags: `1143815894`, `2339607491`; Operon adds 120+ IPC endpoints across 18 sub-interfaces but currently unavailable on Linux |
| v1.1.8629 | `dA()` | `JX` | `Oet()` | New GrowthBook flag `4201169164` (remote orchestrator / "manta"); `Qn()`→`Hn()` flag reader; `Bx()`→`Hk()` listener; sessions-bridge gate changed from single var to triple (`let f,p,h; h=f\|\|p`); 16 new i18n locale files; no structural changes to feature flag architecture |
| v1.1.9134 | `rw()` | `yre` | `Kge()` | New `wakeScheduler` feature (17 total); `operon` now in static registry too (`Ztn()` returns unavailable); `chillingSlothFeat` darwin gate removed upstream; `jtn()` has native Linux support; `Hn()`→`kn()` flag reader; `Hk()`→`bC()` listener; `xy()`/`$o()`→`_b()`/`js()` value flags; 4 new GrowthBook flags; 1 removed (`3196624152` Phoenix Rising); `$s` variable with `$` in mainView.js preload |
| v1.1.9669 | `_b()` | `Cie` | `fve()` | **New `computerUse` feature** (18 features, 2 async overrides); `chillingSlothFeat` darwin gate re-introduced; `Vn()` flag reader; `wR()` listener; `j1()`/`Js()` value flags; new flags: `3691521536` (stealth updater), `3190506572` (Chrome perms); remote orchestrator (`4201169164`) removed from GrowthBook (hardcoded off); Promise.all pattern in async merger |
| v1.2.234 | `Uw()` | `Lse` | `I_e()` | Same 18 features; `fn()` flag reader; computer-use platform gate now Set-based (`ese = new Set(["darwin","win32"])`); `operon` static entry unconditionally unavailable (`$gn()`), async override adds 5s delay; `floatingAtoll` state sync via new GrowthBook flag `1985802636`; read_terminal server now natively supports Linux; 38+ GrowthBook flags |
| v1.569.0 | `$w()` | `tse` | `V0e()` | Same 18 features; `Sn()` flag reader; `chillingSlothEnterprise` spelling fixed (was `chillingSlottEnterprise` in earlier builds); async merger `$w()` uses `$` in name (required `[\w$]+` regex fix in patch); 3 new GrowthBook flags (`286376943`, `1434290056`, `2392971184`); `1143815894` re-added; several dispatch-era flags removed from boolean calls |
| v1.1062.0 | `Ow()` | `xse` | `m0e()` | Same 18 features (17 static + louderPenguin async); `rn()` flag reader; function renames only; 2 new GrowthBook flags (`2114777685` cowork CU-only mode, `3371831021` cuOnlyMode); 6 dispatch-era flags removed (`3558849738`, `3572572142`, `4201169164`, `1585356617`, `2199295617`, `2860753854`); HTTP header pattern changed (`,` separator instead of `;` — fixed in patch) |
| v1.1348.0 | `gb()` | `eoe` | `Kwe()` | Same 18 features; `tn()` flag reader; `LI()` listener; `js()`/`$b()` value flags; `floatingAtoll` now preference-gated (`$wn()` reads `floatingAtollActive`); 1 new boolean flag (`4040257062` memory routing); 3 new value flags (`254738541` prompt, `4066504968` setup-cowork, `365342473` telemetry scrub); 2 removed (`927037640` subagent model, `3190506572` Chrome perms); Operon 31→33 sub-interfaces (`OperonDesktop`, `OperonMcpToolAccessProvider`); all 34 patches applied without modification |
| v1.1617.0 | `wb()` | `Soe` | `bbe()` | Same 18 features; `rn()` flag reader; `ZI()` listener; `Gs()`/`Db()` value flags; no new/removed GrowthBook flags; platform gate `z5e`→`g5e`; new `radar` MCP server (disabled); 3 force-ON flags (`2976814254`, `3246569822`, `1143815894` in `m6r` map); new renderer windows (`buddy_window/`, `find_in_page/`); new deps (`node-pty`, `ws`); all 35 patches applied without modification |
| v1.2278.0 | `eA()` | `yue` | `CEe()` | Same 18 features; `Zr()` flag reader; `VI()` listener; `xs()`/`_A()` value flags; `chillingSlothFeat` gate changed `g5e`→`IOe` (darwin\|\|win32, was darwin-only); platform booleans `hi`/`vs`/`IOe`; 5 new boolean flags (`286376943`, `1434290056`, `2345107588`, `2392971184`, `2725876754`); 1 new value flag (`1893165035` SDK error auto-recovery); new `index.pre.js` bootstrap file with enterprise config; enterprise config switched from switch/case to ternary; 3 patches updated (`fix_cowork_first_bash.py`, `fix_cowork_linux.py`, `fix_enterprise_config_linux.py`) |
| v1.2581.0 | `iA()` | `jue` | `XEe()` | **New `coworkKappa` feature** (19 features, 3 async overrides); `Yr()` flag reader; platform vars `_s`/`c3e`; async merger now 3-way `Promise.all` (louderPenguin + operon + coworkKappa); 1 new flag (`123929380` coworkKappa/consolidate-memory); 1 removed flag (`4040257062` memory path routing); `fix_tray_dbus.py` updated (`[\w$]+` for tray variable with `$`) |
| v1.2773.0 | `Hb()` | `Mle` | `G1e()` | Same 19 features; `Wr()` flag reader; `QR()` listener; `us()`/`cA()` value flags; platform vars `pi`/`vs`/`r6e`; `chillingSlothFeat` gate changed from `process.platform!=="darwin"` to `r6e` (darwin\|\|win32); `floatingAtoll` now always supported (`Rkn()` unconditional, was preference-gated); 4 new flags (`919950191` LAM tool search, `2140326016` author stubs error, `2216480658` VM outputs, `3858743149` maxThinkingTokens); 3 removed flags (`1585356617` epitaxy, `2199295617` AutoArchive, `4201169164` remote orchestrator); MCP registration `One()`→`ooe()`; computer-use Set `ese`→`ele`; all patches compatible |
| v1.3036.0 | `nA()` | `ode` | `ESe()` | Same 19 features; `Wr()` flag reader unchanged; `Xk()` listener (was `QR()`); `fs()`/`wA()` value flags (was `us()`/`cA()`); platform vars `hi` (darwin, unchanged)/`xce` (win32, was `vs`)/`UMe` (darwin\|\|win32, was `r6e`); 4 new flags (`658929541` LAM setModel buffer, `1496450144` CLAUDE_CODE_ENABLE_TASKS, `2800354941` plugin/skill sort, `2815031518` LocalSessionMgr setModel buffer); 3 removed flags (`159894531` ENABLE_TOOL_SEARCH, `919950191` LAM tool search, `2678455445` MCP SDK server mode); MCP registration `ooe()`→`kce()`; **Patch 3c removed from `enable_local_agent_mode.py`** — upstream dropped the Desktop-side ENABLE_TOOL_SEARCH="false" override, user settings.json now passes through; all other patches compatible |
| v1.3109.0 | `J0()` | `ewA` | `aFA()` | Same 19 features; **webpack re-minify only — no GrowthBook flag additions/removals, no new MCP servers, no new IPC handlers, no new `process.platform` gates vs v1.3036.0**; `Wr()`→`Ti()` flag reader; `Xk()`→`wG()` listener; `fs()`/`wA()`→`Es()`/`di()` value flags; platform vars `hi`→`en` (darwin), `xce`→`ws` (win32), `UMe`→`WhA` (darwin\|\|win32); MCP registration `kce()`→`DfA()`; dispatch IPC bridge re-minified (`rjt` item `s→n`, auto-wake session `n→i`, notification `s→n`, child session `e→A`, index `r→t`, logger `B/P→M`) — `fix_dispatch_linux.py` sub-patches F and J updated with `[\w$]+` captures; all 41 patches compatible without regex changes elsewhere |
| v1.3561.0 | `A_()` | `gwA` | `GGA()` | Same 19 features; `Ti()`→`fi()` flag reader; `wG()`→`bG()` listener; `Es()`/`di()`→`zn()`/`f_()` value flags; platform vars `en` unchanged (darwin), `ws`→`ys` (win32), `WhA`→`bfA` (darwin\|\|win32); MCP registration `DfA()`→`gpA()`; computer-use Set `ele`→`rwA`, checker `Jne()`→`nBA()`; 2 new GrowthBook flags (`1496676413` SSH plugins, `2023768496` trusted device); `123929380` added to force-ON defaults; locale i18n moved to `ion-dist/i18n/` with `.overrides.json`; all 42 patches compatible without regex changes |
| v1.3883.0 | `s_()` | `FwA` | `lUA()` | **New `coworkArtifacts` feature** (20 features, 4 async overrides); `Ii()` flag reader; `FG()` listener; `y_()`/`zn()` value flags; async merger now 4-way `Promise.all` (louderPenguin + operon + coworkKappa + coworkArtifacts); 2 new GrowthBook flags (`2049450122` session handoff, `2192324205` dispatch structured content forwarding); locale i18n JSONs removed from app.asar (moved to resources/ alongside asar); upstream `rjt()` message filter expanded (adds dispatch tool name variables `SU`/`T4` behind a gate parameter — `fix_dispatch_linux.nim` Patch F updated to match new pattern); new `@ant/claude-swift` module (macOS-only, no Linux impact); `@ant/claude-native-binding.node` bundled in asar; MCP registration `gpA()`→`FpA()`; 1 patch updated (`fix_dispatch_linux.nim`); 41 patches compatible without changes |
| v1.4758.0 | `d_()` | `$yA` | `yFA()` | **2 new features:** `chillingSlothPool` (GrowthBook `1992087837`), `markTaskComplete` (GrowthBook `3732274605`) → 22 features, 5 async overrides; `louderPenguin` moved from static to async-only; `zt()` flag reader; `backgroundThrottling:!1` removed from webPreferences (upstream default now used); `process.resourcesPath` removed from `index.pre.js`; `checkTrust`/`saveTrust` gained `DQ()` path expansion; CU teach overlay gate moved before TCC stub (ternary); ion-dist platform enum `W`→`G`; yukonSilver `formatMessage` now called via `Qe().formatMessage` (function call before property access); 6 patches updated, all 42 compatible |
| v1.5354.0 | `v_()` | `ZDA` | `MW()` | **2 new dev-gated features:** `framebufferPreview` (VNC preview, GrowthBook `1928275548`), `iosSimulator` (macOS-only) → 24 features, 5 async overrides unchanged; `Pt()` flag reader; `fM()` listener; `Bn()` value flag reader; platform vars `Zr` (darwin), `ys` (win32), `BwA` (darwin\|\|win32); MCP registration `gpA()`→`qwA()`; 13 new boolean GrowthBook flags; 2 new value flags (`1004628546`, `3229517805`); 1 removed flag (`365342473` telemetry scrub); `1696890383` added to force-ON defaults; sessions-bridge gate variable position changed (not last in `let` decl); dispatch `openPath` gained `Tc()` wrapper; ion-dist SPA code-split (842→1612 files, 85→105 MB); 3 patches fixed (`fix_window_bounds`, `fix_dispatch_linux`, `fix_dispatch_outputs_dir`); all 44 compatible |
| v1.6259.0 | `Y_()` | `xDA` | `UO()` | **2 new macOS-only features:** `androidEmulator` (dev-gated + macOS), `grandPrix` (device pairing, macOS + GrowthBook `873030668`) → 26 features, 5 async overrides unchanged; `Jt()` flag reader; `kM()` listener; `lp()` single-value flag reader; `dn()` multi-key flag reader; platform vars `Xi` (darwin), `Ds` (win32), `ryA` (darwin\|\|win32); 3 new boolean flags (`982691970`, `1802019210`, `2307090146`); 3 new value flags (`873030668`, `1126577245`, `2921038508`); 1 removed (`839037100`); `2307090146` added to force-ON defaults; Vertex auth replaced by generic `interactiveAuth`; 18 new IPC endpoints; `desktopTopBar` now always supported; all 43 patches compatible |
| v1.6259.1 | `v_()` | `ZDA` | `MW()` | **3 features removed:** `floatingAtoll` (always supported, now gone), `androidEmulator` (dev-gated macOS), `grandPrix` (macOS-only device pairing) → 23 features, 5 async overrides unchanged; `Pt()` flag reader; `fM()` listener; `ew()` single-value flag reader; `Bn()` multi-key flag reader; platform vars `Zr` (darwin), `ys` (win32), `BwA` (darwin\|\|win32); MCP registration still `qwA()`; computer-use Set `rwA`→`qDA`; force-ON defaults map: `2307090146` removed (5→5 entries, replaced by existing); async merger helpers `DFA`→`D1A`, `j_r`→`evr`, `mFt`→`jxt`; new MCP server `"skills"` (list_skills, search_skills); new Chrome tools (browser_batch, list_connected_browsers, select_browser); update_plan removed from Chrome; new tools: mark_chapter (ccd_session), retire_card (radar), propose_skills (cowork); all 43 patches compatible |
| v1.6608.0 | `pw()` | `woA` | `pt()` | +framebufferPreview, +iosSimulator, +androidEmulator, +grandPrix, -operon; 6 flags removed → 23 static + 4 async = 27 total features; `pt()` flag reader (was `Pt()`); async merger reduced from 5→4 overrides (operon removed); 6 GrowthBook flags removed: `1306813456`, `1496450144`, `2216480658`, `2433104842`, `2486083521`, `4019128077` (all operon/CU-related); louderPenguin async check `evr()`→`Nvi()`; all 43 patches compatible |
| v1.6608.1 | `pw()` | `DoA` | `pt()` | **Webpack re-minify only** — no new/removed features or GrowthBook flags; `MW()`→`DT()` (production gate), `woA`→`DoA` (merger), `fM()`→`Cm()` (listener), `ew()`→`wr()` (single-value reader), `Bn()`→`OQ()` (multi-key reader), `Nvi()`→`vbi()` (louderPenguin async), `D1A()`→`dhA()` (cowork helper), `lrA()`→`BrA()` (MCP registration); 4 new session config keys under `1978029737`: `coworkWebFetchPrompt`, `memoryIndexSnapshotIdleMs`, `peakHoursStartPst`, `peakHoursEndPst`; all 43 patches compatible |
| v1.6608.2 | `pw()` | `DoA` | `pt()` | **No feature flag changes** — same 27 features, same function names (`pw`, `DoA`, `mT`, `ft`, `Cm`, `wr`, `OQ`); 21 new server-side GrowthBook flags observed (see "New Server-Side GrowthBook Flags in v1.6608.2"); MCP registration renames: `lrA()`→`BrA()` (already in v1.6608.1), `MG`→`I_`, `VqA`→`xSA`, `Y7()`→`pq()`; all 43 patches compatible |
| v1.7196.0 | `pw()` | `woA` | `pt()` | **No new/removed features** - same 27 features (23 static + 4 async overrides); `wr()` single-value reader removed (`pr()` now handles value reads); async merger reverted `DoA`->`woA`, MCP registration reverted `BrA()`->`lrA()`, display labels `xSA`->`FSA`; computer-use Set `QoA`->`BoA`; platform vars unchanged (`or`/`fn`/`OiA`); `pw()`, `pt()`, `Cm()`, `OQ()`, `DT()`, `Gu` all unchanged; no new GrowthBook flags; imagine `isEnabled` may gain `ccd` session type (flag `2204227020`) in future builds; `pt()` may gain pre-return telemetry call in future builds; 3 patches refreshed by @boommasterxd with forward-looking fallbacks; all 45 patches compatible |
| v1.8089.0 | `eD()` | `UcA` | `St()` | **No new/removed features** - same 25 features (23 static + 4 async overrides, 2 features removed vs v1.7196.0 total count adjustment); major renames: `pw()`->`eD()`, `woA`->`UcA`, `DT()`->`Nb()`, `pt()`->`St()`, `Cm()`->`AS()`; platform vars `or`->`Lr` (darwin), `fn`->`Io` (win32), `OiA`->`pj` (darwin\|\|win32); supported constant `saA`->`C5`; computer-use Set `QoA`->`NcA`; GrowthBook storage `Gu`->`nQ`; 6 new boolean GrowthBook flags (`245679952`, `1129419822`, `1496676413`, `2049450122`, `2192324205`, `2800354941`); 1 new non-boolean flag (`4274871493`); 1 new listener flag (`180602792` midnightOwl); 8 removed flags (`982691970`, `1802019210`, `2216480658`, `2860753854`, `3298006781`, `3858743149`, `3885610113`, `4019128077`); `2204227020` now gates Visualize for CCD sessions; new `floatingPenguinEnabled` pref; `3246569822` added to force-ON defaults (`k_i`); all 45 patches compatible |
| v1.8555.2 | `Np()` | `SIA` | `PM()` | **3 new features:** `tearOffHalo` (macOS >= 13 halo overlay), `grandPrixRequest` (darwin service requests), `bootstrapConfig` (dev-gated) - 27 total (26 static + louderPenguin async-only); major renames: `eD()`->`Np()`, `UcA`->`SIA`, `Nb()`->`PM()`, `St()`->`wt()`, `AS()`->`Bm()`, `OQ()`->`Pr()`; new `Lh()` single-value reader (reads `.value` from `CQ` storage); platform vars `Lr`->`Or` (darwin), `Io`->`mo` (win32), `pj`->`P3` (darwin\|\|win32); supported constant `C5`->`gK`; computer-use Set `NcA`->`hIA`, checker `fIA()`; GrowthBook storage `nQ`->`CQ`; force-ON defaults `k_i`->`uNi`; dispatch constant `_ht`->`mpt`; async merger helper `syA`->`ZyA`; 1 new boolean flag (`434204418` MCP non-blocking connection); 2 new listener flags (`4150329283` cloud sync drive, `2358734848` hardware buddy); 2 removed boolean flags (`658929541`, `2815031518` setModel buffer checks); 1 removed value flag (`2921038508` cowork memory guide prompt); `2940196192` added to force-ON defaults map |
| v1.12603.1 | `aD()` | `fSA` | `vR()` | **Point release on v1.12603.0** - minimal change (+446 bytes, full re-minify of the same code). **No new/removed features** - same **37 static + `louderPenguin` async-only = 38 total**. **Function renames:** static registry `sD()`->`aD()` (all other names unchanged: merger `fSA`, dev-gate `vR()`, flag reader `dt()`, supported constant `aB`, cowork helper `eYA()`, 5s-delay helper `SPt()`). **GrowthBook delta:** 1 added (`1703762832` - gates `onModelRefusalFallback` retry behavior in `AgentModeSessionManager`: when ON, a refusal response with direction `"retry"` triggers a fallback; no platform gate, purely server-side rollout), 0 removed. `enable_local_agent_mode.nim` 12-flag override list unchanged (new flag `1703762832` is a pure server-rollout behavioral flag with no platform gate - Linux is unaffected; no new darwin/win32-gated features); all 50 patches applied without modification. |
| v1.12603.0 | `sD()` | `fSA` | `vR()` | **Version bump v1.11847.5 -> v1.12603.0 (~760 builds, full re-minify).** **1 new static feature:** `artifactsPane:DPt()` (gated solely by NEW GrowthBook flag `2115990222`, no platform gate) -> **37 static + `louderPenguin` async-only = 38 total**; no features removed. **`artifactsPane` is now the FIRST key in the registry** - rg anchors using `return\{nativeQuickEntry` no longer match the registry opening; anchor on `return\{artifactsPane` or `ccdPlugins` instead. `builtinMcpPresets` changed from dev-gated `xur(()=>Bu)` to bare `aB` (always supported in the registry; production gating moved to the usage site: `NODE_ENV!=="production"\|\|desktopBootFeatures.builtinMcpPresets.status==="supported"`), so the bundle is back to a single `app.isPackaged` dev-gate function. Async merger shape unchanged: 5-way `Promise.all` -> `{...sD(),louderPenguin:A,coworkKappa:e,coworkArtifacts:t,markTaskComplete:i,epitaxyMcpApps:r}` via `Promise.all([fqr(),eYA(()=>dt("123929380")),eYA(()=>dt("2940196192")),eYA(()=>dt("3732274605")),SPt(()=>dt("3516166472"))])`. Function renames: registry `Rw()`->`sD()`, merger `PBA`->`fSA`, dev-gate `OS()`->`vR()` (`function vR(A){return cA.app.isPackaged?{status:"unavailable"}:A()}`, electron var `oA`->`cA`), flag reader `lt()`->`dt()`, GrowthBook storage `zd`->`gf`, telemetry helper `Hz`->`LAA`, listener `Vh()`->`Em()`, object reader `Vr()`->`Qn()`, NEW value-with-default reader `LC(id,default)`, supported constant `Bu`->`aB`, louderPenguin helper `Xur()`->`fqr()` (still darwin\|\|win32 gate + `await kk(),dt("4116586025")`), cowork helper `JNA()`->`eYA()`, 5s-delay helper `zQt()`->`SPt()`, yukonSilver `DZA()`->`Lae()`, quietPenguin inner `Wur()`->`Bqr()` (still the only darwin\|\|win32 fn matching Patch 1), chillingSlothFeat `Jur()`/`Qz`->`lqr()`/`cAA` (`cAA=cn\|\|zo`), force-ON defaults map `yKi`->`Vdr`, Zod feature schema `Kji` (status union `ko`, includes `artifactsPane` + all 12 patch-overridden features). **GrowthBook delta:** 4 added (`2115990222` artifactsPane gate, `2745857735` LAM folder-access requests, `884132720` oauthScope passthrough, `3932491586` VM optional mounts - read via new `LC()` reader, force-OFF in `Vdr`), 0 removed. `enable_local_agent_mode.nim` 12-flag override list unchanged (none of the 4 new flags is darwin/win32-gated, so none needs forcing for Linux; `artifactsPane` follows the `epitaxyMcpApps` precedent of leaving pure server-rollout features alone); all 50 patches applied without modification. |
| v1.11847.5 | `Rw()` | `PBA` | `OS()` | **Version bump v1.11187.4 -> v1.11847.5 (~660 builds, full re-minify).** **3 new static features:** `coworkRemoteSessionSpaces:Bu` and `coworkBranchSession:Bu` (both always supported, no platform gate, no override needed) and `epitaxyMcpApps` (static `{status:"unavailable"}` + NEW async override) -> **36 static + `louderPenguin` async-only = 37 total**; no features removed. **Async merger now 5-way** `Promise.all`: `{...Rw(),louderPenguin:A,coworkKappa:e,coworkArtifacts:t,markTaskComplete:i,epitaxyMcpApps:r}` via `Promise.all([Xur(),JNA(()=>lt("123929380")),JNA(()=>lt("2940196192")),JNA(()=>lt("3732274605")),zQt(()=>lt("3516166472"))])`. Function renames: registry `Dw()`->`Rw()`, async merger `SBA`->`PBA`, dev-gate `MS()`->`OS()` (`function OS(A){return oA.app.isPackaged?{status:"unavailable"}:A()}`, electron var `sA`->`oA`; 2nd dev-gate `xEr()`->`xur()` for `builtinMcpPresets`), `louderPenguin` async helper `XEr()`->`Xur()` (still `darwin\|\|win32` gate + `await pR(),lt("4116586025")`), cowork helper `mNA()`->`JNA()` (5s delay now in inner `zQt()`), supported constant `_d`->`Bu`; GrowthBook bool reader `lt()` unchanged; `quietPenguin` inner `Wur()` is the only darwin\|\|win32 feature fn (1 match for Patch 1); `chillingSlothFeat:Jur()` uses `Qz` variable gate. **GrowthBook delta:** 73 distinct boolean flag IDs (was 68); 8 added (`3516166472` epitaxyMcpApps/MCP-apps + `/epitaxy` side-chat, `1109029378` macOS tray usage menu, `1936081873` system-prompt build-skip, `1997559319` refusal_fallback_prompt dialog kind, `2232207471` CLI governor session cap, `2724639973` CLI governor eviction, `3633961296` plugin enabled-state backfill, `3807767338` policy-limits session seeding), 1 removed (`3638165567`). `enable_local_agent_mode.nim` 12-flag override list unchanged (all 25 sub-patches match; `epitaxyMcpApps` intentionally NOT forced on - experimental, not needed for Linux Cowork/Code/Agent-Mode). 1 patch fixed this release (`fix_claude_code` getStatus - upstream added `||await this.getHostPreseedInPlacePath()` to the first if-condition), all 48 applied. |
| v1.11187.4 | `Dw()` | `SBA` | `MS()` | **Version bump v1.10628.2 -> v1.11187.4 (~560 builds, full re-minify).** **1 new static feature** `coworkArtifactPopout:_d` (always supported, no platform gate, no override needed) -> **33 static + `louderPenguin` async-only = 34 total**; no features removed. Merger return identical shape: `{...Dw(),louderPenguin:A,coworkKappa:e,coworkArtifacts:t,markTaskComplete:i}` via `Promise.all([XEr(),mNA(()=>lt("123929380")),mNA(()=>lt("2940196192")),mNA(()=>lt("3732274605"))])`. Function renames: registry `Aw()`->`Dw()`, async merger `LCA`->`SBA`, dev-gate `Dm()`->`MS()` (`function MS(A){return sA.app.isPackaged?{status:"unavailable"}:A()}`, electron var `aA`->`sA`; 2nd dev-gate `xEr()` used only by `builtinMcpPresets`), `louderPenguin` async helper `Fsr()`->`XEr()` (still `darwin\|\|win32` gate, now also `await IR(),lt("4116586025")`), cowork helper `pRA()`->`mNA()`, GrowthBook bool reader `It()`->`lt()`, supported constant `Xd`->`_d`. `bootstrapConfig` changed from `MS()`-gated to bare `_d` (always supported); `desktopTopBar:ZEr()` unconditional `{status:"supported"}`. **GrowthBook delta** (vs v1.9659.4, the only local prior bundle - spans the full jump): 5 added (`124685897` template-subst, `1323782925` APe qualifier, `1609612026` marketplace install, `2720310975` side-chat tools, `790863764` device_bash), 1 removed (`3638165567`). `enable_local_agent_mode.nim` 12-flag override list unchanged (all 25 sub-patches match; both new chat features still in the Zod `.partial()` schema); 2 patches fixed this release for refactored code (`fix_utility_process_kill`, `fix_asar_folder_drop` Patch B), all 48 applied. |
| v1.10628.2 | `Aw()` | `LCA` | `Dm()` | **Webpack re-minify point release on v1.10628.0** (v1.10628.1 not observed on the public download channel) - same **32 static + `louderPenguin` async-only = 33 total**, identical static feature names (`claudeDesignWindow`/`builtinMcpPresets` both retained, none added/removed), merger return identical (`{...Aw(),louderPenguin:e,coworkKappa:A,coworkArtifacts:t,markTaskComplete:i}` via `Promise.all([Fsr(),pRA(()=>It("123929380")),pRA(()=>It("2940196192")),pRA(()=>It("3732274605"))])`); **unusually light re-minify - most function names held:** registry `Aw()`, async merger `LCA`, dev-gate `Dm()` (`function Dm(e){return aA.app.isPackaged?{status:"unavailable"}:e()}`, electron var `aA`), `louderPenguin` async helper `Fsr()` (still `darwin\|\|win32` gate), cowork helper `pRA()`, GrowthBook bool reader `It()`, computer-use Set `MCA` (`new Set(["darwin","win32"])`, `MCA.has(process.platform)`), win32 var `ro`, darwin\|\|win32 var `O$` all unchanged from v1.10628.0; renamed only: supported constant `XQ`->`Xd` (`{status:"supported"}`), chatTab/chatCodeExecution gate fns `R6e`->`R5e`/`M6e`->`M5e`, cowork 5s-delay helper `u9e`->`u6e`, yukonSilver `WjA`->`W8A`, `zKA`->`z1A`, `$jA`->`$8A`, tray fn `Y6A`->`Y5A` / tray var `VE` unchanged (`fix_tray_dbus.nim`). 68 distinct boolean GrowthBook flag IDs in the raw bundle, all documented key flags present; both new features still in Zod `.partial()` schema; ion-dist `c71860c77-CDhE5jkR.js`->`c71860c77-CV0D52ti.js` (`mountPath` still mac/win-only, 90 MB/691 JS/909 files unchanged); platform gates darwin 65 / win32 113 / linux 5 (zero swing, no new PORTABLE gate); `enable_local_agent_mode.nim` 12-flag override list unchanged; all 48 patches applied without modification |
| v1.10628.0 | `Aw()` | `LCA` | `Dm()` | **Major version bump v1.9659.4 -> v1.10628.0 (~1000 builds).** **2 new static features:** `claudeDesignWindow` (`claudeDesignWindow:XQ`, always supported, no platform gate, no renderer window) and `builtinMcpPresets` (`builtinMcpPresets:Dm(()=>XQ)`, dev-gated on all platforms, gates built-in MCP presets like `m365`/Microsoft 365) -> **32 static + `louderPenguin` async-only = 33 total**; no features removed, both new features in the Zod `.partial()` schema. Function renames (re-minify): registry `Yp()`->`Aw()`, async merger `IlA`->`LCA` (still `{...Aw(),louderPenguin:e,coworkKappa:A,coworkArtifacts:t,markTaskComplete:i}` via `Promise.all([Fsr(),pRA(()=>It("123929380")),pRA(()=>It("2940196192")),pRA(()=>It("3732274605"))])`), dev-gate `um()`->`Dm()` (`function Dm(e){return aA.app.isPackaged?{status:"unavailable"}:e()}`, electron var `aA` unchanged), `louderPenguin` async helper `Frr()`->`Fsr()` (still `darwin\|\|win32` gate), `quietPenguin` inner `Lsr`, cowork async helper `V0A`->`pRA`, GrowthBook bool reader `Bt()`->`It()`, supported constant -> `XQ` (`{status:"supported"}`), computer-use Set `rlA`->`MCA` (`new Set(["darwin","win32"])`, `MCA.has(process.platform)`), platform vars `Or`/`mo`/`P3`->`Yr`(darwin)/`ro`(win32)/`O$`(darwin\|\|win32), tray fn `Y6A` / tray var `VE` (MCP internal-registration `LYA()`-line not re-verified this release; roster unchanged). **GrowthBook delta** (empirical patched-v1.9659.4-install vs fresh-v1.10628.0 binary; no clean prior MSIX available): ~17 flag IDs newly present (traced new: `124685897` template-subst, `1609612026` marketplace install, `2143883161` `/code/` route gate, `2720310975` side-chat tools, `2688060585`+`3269331205` autoMode force-ON defaults; plus re-appearing historical: `1129419822`, `1496676413`, `1824824999`, `2067027393`, `2114777685`, `2192324205`, `2204227020`, `245679952`, `2800354941`, `3444158716`, `4274871493`), 3 removed (`3242661803`, `3638165567`, `3858743149` maxThinkingTokens); 3 force-ON flags our patches rewrite (`1992087837`/`2216414644`/`3732274605`) excluded as patch artifacts. `enable_local_agent_mode.nim` 12-flag override list unchanged; ion-dist `c71860c77-BOyfE2Py.js`->`c71860c77-CDhE5jkR.js` (`mountPath` still mac/win-only); platform gates darwin 64->65 / win32 112->113 / linux 5 (re-minify noise, no new PORTABLE gate); all 48 patches applied without modification (166 `[OK]` sub-patterns, 0 `[FAIL]`) |
| v1.9659.4 | `Yp()` | `IlA` | `um()` | **Webpack re-minify point release on v1.9659.2** (upstream skipped v1.9659.3 on the public download channel) - same 31 features (30 static + `louderPenguin` async-only), same 30 static feature names, `chatTab`/`surfaceTogglesPreview` still the 2 newest, no features added/removed; function renames vs v1.9659.2 (fresh identifiers only): registry `xp()`->`Yp()`, async merger `olA`->`IlA` (still `{...Yp(),louderPenguin:e,coworkKappa:A,coworkArtifacts:t,markTaskComplete:i}` via `Promise.all([Frr(),V0A(()=>Bt("123929380")),V0A(()=>Bt("2940196192")),V0A(()=>Bt("3732274605"))])`), dev-gate wrapper `Em()`->`um()` (`function um(e){return aA.app.isPackaged?{status:"unavailable"}:e()}`, electron var `aA` unchanged), `louderPenguin` async helper `wrr()`->`Frr()` (still `darwin\|\|win32` gate, returns `unavailable` on Linux), cowork async helper `V0A`; GrowthBook bool reader `Bt()` unchanged; computer-use Set `XEA`->`rlA` (`new Set(["darwin","win32"])`, checked via `rlA.has(process.platform)`); 71 GrowthBook flag IDs unchanged; `fix_tray_dbus.nim` this release: tray fn `Jfi`, tray var `RQ`, menu var `mm`; ion-dist byte-identical (`c71860c77-BOyfE2Py.js`, `mountPath` still mac/win-only); platform gates darwin 60->64 / win32 111->112 / linux 5 (re-minify noise, no new PORTABLE gate); `enable_local_agent_mode.nim` 12-flag override list unchanged; all 47 patches applied without modification |
| v1.9659.2 | `xp()` | `olA` | `Em()` | **Webpack re-minify point release on v1.9659.1** - same 31 features (30 static + `louderPenguin` async-only), `chatTab`/`surfaceTogglesPreview` still the 2 newest, no features added/removed; function renames vs v1.9659.1 (fresh identifiers only): registry `Yp()`->`xp()`, async merger `slA`->`olA` (still `{...xp(),louderPenguin:e,coworkKappa:A,coworkArtifacts:t,markTaskComplete:i}` via `Promise.all([wrr(),Bt("123929380"),Bt("2940196192"),Bt("3732274605")])`), dev-gate wrapper `lm()`->`Em()` (`function Em(e){return aA.app.isPackaged?{status:"unavailable"}:e()}`), `louderPenguin` async helper still `wrr()`; GrowthBook bool reader `Bt()` and computer-use Set `XEA` (`new Set(["darwin","win32"])`, checker `AlA()`) unchanged from v1.9659.1; no GrowthBook flag changes; `fix_tray_dbus.nim` this release: tray fn `G9A`, tray var `PE`; ion-dist unchanged (`c71860c77-BOyfE2Py.js`, `mountPath` still mac/win-only); all 47 patches applied without modification |
| v1.9659.1 | `Yp()` | `slA` | `lm()` | **2 new features:** `surfaceTogglesPreview` (`lm()` dev-gated, always `unavailable` in production), `chatTab` (3p-bootstrap-gated via `aze()` = `desktopBootFeatures.chatIn3p.status==="supported"` && `chatTabEnabled===true`, only active in third-party whitelabel builds) → **30 static + `louderPenguin` async-only = 31 total**; **no features removed** (all 28 static from v1.9255.2 retained); function renames (webpack re-minify): registry `Gp()`→`Yp()`, async merger `pEA`→`slA`, bool flag reader `Ct`→`Bt`, async helper `A0A`→`x0A`, dev-gate wrapper `wD()`→`lm()` (NB: the v1.9255.2 row labels this `PM()` in error; `PM()` does not exist in v1.9255.2 either, the dev-gate was already `wD()`), supported constant `_M`→`Ww`; louderPenguin async still `wrr()` (`darwin\|\|win32` gate, returns `unavailable` on Linux); **GrowthBook deltas verified clean** against freshly extracted v1.9255.2 baseline: 71 boolean flag IDs identical, 0 added/removed (async merger still gates `louderPenguin`/`coworkKappa`/`coworkArtifacts`/`markTaskComplete` via `Bt("4116586025")`/`Bt("123929380")`/`Bt("2940196192")`/`Bt("3732274605")`); 1 new numeric remote-config value `1629866860` (claude_code session limit, read via `ad()`, not a boolean toggle, not flag-relevant); `enable_local_agent_mode.nim` 12-flag override list unchanged (the 2 new features are dev-/3p-gated and don't block Linux Cowork/Code/Agent-Mode paths; all overridden flags remain in the Zod `.partial()` schema; validated 25/25 sub-patches, `node --check` OK); all 47 patches compatible without any code change |
| v1.9255.2 | `Gp()` | `pEA` | `PM()` | **2 new features:** `chatIn3p` (PM() dev-gated, third-party chat), `chatCodeExecution` (`qWe(Vi())` 3p config presence check) - 29 total (28 static + louderPenguin async-only); registry rename `Np()`->`Gp()`, async merger rename `SIA`->`pEA` (still spreads `Gp()` + 4 async overrides `louderPenguin`/`coworkKappa`/`coworkArtifacts`/`markTaskComplete` gated by `Ct("4116586025")`/`Ct("123929380")`/`Ct("2940196192")`/`Ct("3732274605")`); tray function (`_5A` in v1.9255.0 / `R6A` in v1.9255.2), tray var (`OE` in v1.9255.0 / `xE` in v1.9255.2) and menu var (`Ak` / `LM`) now merged into single `let X=null,Y=null;` decl with another function between decl and the tray function - `fix_tray_dbus.nim` rebased to extract tray var from `X&&(X.destroy(),X=null)` pattern inside the tray-function body rather than from `let ([\w$]+)=null;function ...`; v1.9255.2 is a webpack re-minify only point release on top of v1.9255.0 (4.2 MB diff, fresh identifiers everywhere) - all 47 patches stayed compatible without any code change between v1.9255.0 and v1.9255.2; ion-dist main `c71860c77-*` chunk renamed `c71860c77-CgRWbV12.js`->`c71860c77-DFJHDHrp.js`, code-split 16->20 sub-chunks (677 total JS files, was 667), `mountPath` still lacks `linux` key so `fix_ion_dist_linux.nim` still required; `enable_local_agent_mode.nim` 12-flag override list (`quietPenguin`, `louderPenguin`, `chillingSlothFeat`, `chillingSlothLocal`, `chillingSlothPool`, `yukonSilver`, `yukonSilverGems`, `ccdPlugins`, `computerUse`, `coworkKappa`, `coworkArtifacts`, `markTaskComplete`) unchanged - 2 new features don't block existing Linux Cowork/Code paths and all overridden flags remain in the Zod `.partial()` schema. GrowthBook flag deltas not re-verified against v1.8555.2 baseline (old MSIX was deleted before diff) - see CHANGELOG for partial findings |
| v18.19841.1 | `cH()` | `wKi(e)` | `bWi(e)` | **Major jump v6.28899.2 -> v18.19841.1** (Electron 45.3.3 -> 45.4.1, 696 -> 841 `index.chunk-*` files, registry/merger/store/readers/schema all in `index.chunk-FTNmtlUY.js`; `.vite/build/managedConfigSchemas.js` split out 245 `flatKey:` schemas from `index.pre.js`). **Registry `cH()`:** 199 keys (+28 added, -1 `rubberDuck` removed; `bootPlaceholder` flipped supported -> unavailable); Zod schema `kpe` 200 keys (+28, -1); async merger `wKi(e)` 54 override keys (+8); supported const `iH`; delayed probe `pH` / observer map `uH`; pref defaults/kill-switch `uMt`; store setter `kXt(e,t,n=null)` with `SXt(e)`; 3p rule tables `_Kn` (377) + `vKn` (199); 39 GrowthBook exports (+4: `featuresEvaluatedForOrganization`, `getFeatureChangeCount`, `isReportedSignedInTo`, `noteActiveOrgChangeForFlags`; bool reader `Y` / `.dUt`). **GrowthBook flag delta:** 1,454 quoted 6-10 digit literals - 28 non-template = **1,426** store-consulted flags (+303 added, -27 removed vs v6.28899.2's 1,150); `CATALOG_EXPECTED = 1426`. **Linux-relevant capability/gate changes:** `artifactApps` now ships upstream natively on Linux (gated by `2701212339` & `3427845534` and non-Snap/Flatpak/AppImage `_Zr()`; `fix_artifact_apps_pre_linux.nim` absorbed and removed); **`computerUseCodeTab: TGi("computerUseCodeTab")`** added behind `vti()` -> `FI({requireFreshGrowthBook:!1,codeTab:!0})` (requires Linux flag `3676943315` AND `2461748452`), left server-gated (not forced in `enable_local_agent_mode.nim`, which keeps its 7 forced keys); `hushedHeron` (`()=>!1`) and `gentleQuince` (`()=>!1`) and `movedMenuKeys` (`()=>!1`) remain compiled off. |
| v18.57950.2 | `HU()` | `qU()` | `ySa()` | **Update v18.35363.2 -> v18.57950.2** (Electron 45.6.1 unchanged, 1,009 `index.chunk-*` files, registry/merger/store/readers all in `index.chunk-Dt9imMqh.js`; CJS chunks wrapped in `(function (exports, require, module, __filename, __dirname) { ... })`). **Registry `HU()`:** 225 keys (+16 vs v18.35363.2's 209: `altAndFKeyShortcuts`, `ccdProtectionHistory`, `ccdRemoveFolderOnHost`, `coworkAddedTextStamp`, `mossKite`, `mossyQuillStart`, `newWindowShortcut`, `previewDragMeasure`, `savedResultsOnHost`, `simulatorConsentCard`, `simulatorDeviceModels`, `sshContentSearch`, `startHookFailures`, `terminalRunsOnHost`, `velvetFlameMade`, `wslBashTurns`; 0 removed); store setter `F4t(e,t,n=null)` with `O4t(e)` (adds `Zg` / `$g("3808318891")!=="off"` check before incrementing `N4t`); bool reader `Y` / `.Z$t`, `Qg` / `.Q$t`, `$g` / `.Y$t`, `Xg` / `.K$t`, `f_`. **GrowthBook flag catalog (`js/growthbook_overrides.js`):** **1,694** store-consulted flags (+214 added, -75 removed vs v18.35363.2's 1,555). `enable_local_agent_mode.nim` 7 forced keys unchanged. |
| v19.9903.0 | `eU()` | `NWa(e)` | `jHa(e)` | **Major jump v18.57950.2 -> v19.9903.0** (Electron 45.6.1 -> 45.7.0, 1,009 -> 1,073 `index.chunk-*` files, Agent SDK `0.3.341` (1 copy), registry/merger/store/readers/schema all in `index.chunk-D4L1EZy_.js`; `managedConfigSchemas.js` 261 -> 274 `flatKey:`s). **Registry `eU()`:** 234 keys (+10 added: `ccdNotesOffReachesHosts`, `cloudSessionMentionsOnSsh`, `codeRoutineOrgAsk`, `coworkScheduledTaskMossyQuill`, `frolickingLeaf`, `mcpWriteToolsAlwaysAllow`, `plainCairn`, `remoteLimitHeld`, `rusticHarp`, `simulatorQuietMaple`; -1 removed: `snugglyPeach`; none newly compiled off `!1` or Linux-excluded); async merger `NWa(e)` 65 override keys (+1 `plainCairn`); supported const `qH`; Zod schema `aKe` 235 keys; store setter `K2t(e,t,n=null)` (store `Zh`, tag `Qh`, identity `u2t`, transform `z2t`); 3p rule tables `GIo` (468) + `KIo` (238); 39 GrowthBook exports (bool `Y`/`.U5t`, with-default `_g`/`.W5t`, value `hg`/`.R5t`, keyed `jg`/`.B5t`, readBool `vg`/`.i7t`, peekBool `yg`/`.e7t`). **GrowthBook flag catalog (`js/growthbook_overrides.js`):** **1,751** entries (+100 store-consulted quoted flags, -40 removed quoted flags, -3 removed objkey-only 3p entries vs 1,694; `CATALOG_EXPECTED = 1751`). `enable_local_agent_mode.nim` 7 forced keys unchanged. |
| v19.28495.1 | `vU()` | `MGa(e)` | `wUa(e)` | **Update v19.9903.0 -> v19.28495.1; audited against v19.9903.1 (auto-released without an audit; registry `rU()`, merger `PWa(e)`, gate `MHa(e)`, supported const `XH`, store setter `q2t`/transform `B2t`, 235 registry keys, 65 override keys, 1,751 catalog entries, 274 `flatKey:`s, Agent SDK `0.3.345`).** Electron 45.7.0 unchanged, 1,076 -> 1,146 `index.chunk-*` files, Agent SDK `0.3.347` (1 copy); registry/merger/store/readers/schema all in `index.chunk-Un5AGPd-.js` (was `index.chunk-CRV4-GR5.js`). **Registry `vU()`:** 249 keys (+16, -2 vs v19.9903.1: added `addedFolderListing`, `ccdMcpTurnOnWsl`, `ccdScheduledTaskEffort`, `cloudUseSwitch`, `containerOnlyPane`, `copperLarkI`, `coworkBrowserPopout`, `draftHostContentSearch`, `duskyPlover`, `frolickingQuilt`, `hostFileSave`, `humbleKettle`, `mossyQuillOnHosts`, `previewSound`, `tabShortcuts`, `worktreeHookPolicyInSight`; removed `coworkWatchers` (also gone from the merger) and `tearOffHalo`; `coworkTextNotTyped` flipped static unavailable -> supported, `selfHostedSessions` gate `Fx(tU)` -> `_Wa()`). Newly compiled off: `duskyPlover` (merger `yU("duskyPlover",DHa)` with `function DHa(){return!1}`), plus static-unavailable entries `containerOnlyPane` (merger gate `QPr()==="off"&&tA()`, flag `3424452980`) and `humbleKettle` (merger gate `nIa=()=>Y("1251643603")&&!XH()`); `wslRoutines`, `hushedHeron` and `iosSimulatorDuo` stay `()=>!1`. `copperLarkI` is `A5n()` = `k5n()&&!up()&&u5n()&&!fC()` where `fC()` is the Wayland check, so it is off under Wayland. Async merger `MGa(e)` (anchor `,{...vU(),...Ve}}`, exactly one registry-verified match for `enable_local_agent_mode.nim`): 66 override keys (+3: `containerOnlyPane`, `duskyPlover`, `humbleKettle`; -2: `coworkTextNotTyped`, `coworkWatchers`); supported const `pU`; production gate `wUa(e)` still wraps only `quietPenguin` and `wakeScheduler`; Zod schema `RKe` (`.partial()`, safeParse `JKe`) 250 keys = the 249 registry keys + `louderPenguin`, and it holds all 7 keys `enable_local_agent_mode.nim` forces; store setter `S4t(e,t,n=null)` (store `Qh`, tag `$h`, identity `eg`, transform `h4t`); 3p rule tables `XQo` + `ZQo` (831 entries, 706 in v19.9903.1); 40 GrowthBook exports (+`getCurrentAccountUuid`; bool `Y`/`.ron`, with-default `bg`/`.ion`, value `vg`/`.Qan`, keyed `Fg`/`.eon`, readBool `xg`/`.von`, peekBool `Sg`/`.mon`); `managedConfigSchemas.js` 274 -> 280 `flatKey:`s (+`artifactsClaudeWebSearchEnabled`, `duetEnabled`, `earlySessionStart`, `inferenceBedrockHelperOutput`, `inferenceBedrockWebSearchEnabled`, `windowTitleNamesEnabled`). **GrowthBook flag catalog (`js/growthbook_overrides.js`):** **1,803** entries (1,778 quoted 6-10 digit literals - the same 30 non-flag/dead/force-set literals as before = 1,748 flags, + 55 key-only 3p rule entries; vs the 1,751 template: +120 added, -68 removed, 6 of the removed being key-only 3p entries; `CATALOG_EXPECTED = 1803`). Added entries are tagged `(new in v19.28495.1)`; two of them (`874605702`, `3935945585`) are dormant latched-preference gates (`applies:()=>!1`) kept like the other gates of that table, and none of the 120 is a non-flag constant. Notable additions: `1853920480` (main window title drops the session title when ON), `2657829803` (`previewSound` gate), `347693939` (`frolickingQuilt`, 1p only), `1465716378` (`hostFileSave`), `1045466236` (value flag, `pewter_gorse` notification suppression config), `4031054665` (`cloudUseConsent` default). `enable_local_agent_mode.nim` 7 forced keys unchanged. |
| v19.39161.1 | `MU()` | `V4a(e)` | `N0a(e)` | **Update v19.28495.1 -> v19.39161.1** (Electron 45.7.0 unchanged per `usr/lib/claude-desktop/version`, 1,146 -> 1,180 `index.chunk-*` files; registry/merger/store/readers/schema all in `index.chunk-n7p79k4q.js`, was `index.chunk-Un5AGPd-.js`). **Registry `MU()`:** 243 keys (+3, -9 vs v19.28495.1's 249). Added: `callsSkipVideoEncoders` (static `{status:"unavailable"}`, no gate - **compiled off**, no flag), `opalNewt` (`NU("opalNewt",hZn)`; the main-process IPC stub throws `opalNewt is for macOS alone`, so macOS only), `wslOfferCloudStart` (plain supported const, WSL offer, Windows-side). Removed from registry, schema and bundle: `ccdPreferredBrowser`, `chatIn3p`, `chillingSlothLocal`, `filePreviewNativeViewRouting`, `keptWorktreeDiscardRemote`, `starryFogReach`, `starryFogStart`, `yukonSilverGems`, `yukonSilverGemsCache` (0 hits for each in the new bundle). Flipped supported -> static unavailable: `fabledGlacier`, `fabledGlacierSets`. Still compiled off: `duskyPlover` (`d4a(z1a())` with `z1a=()=>!1`), `gentleQuince` (`NU("gentleQuince",()=>sU()&&gA())` with `sU=()=>!1`). Async merger `V4a(e)` (anchor `,{...MU(),...Ve}}`, exactly one match): **66 override keys, identical key set to v19.28495.1** (the nine removed registry keys were not in it; `yukonSilverGems`/`yukonSilverGemsCache` were inherited from the hoisted yukonSilver value `e`). Supported const `DU`; production gate `N0a(e)` (`u.app.isPackaged?{status:"unavailable"}:e()`) still wraps only `quietPenguin:N0a(F2a)` and `wakeScheduler:N0a(l4a)`. Zod schema `VKe` (`.partial()`) holds the same key changes as the registry (+3, -9) and all of `enable_local_agent_mode.nim`'s forced keys EXCEPT `chillingSlothLocal`, which upstream dropped: the patch still injects `chillingSlothLocal:{status:"supported"}` (an inert safety net, see the patch comment), which the non-strict `.partial()` object does not list. Store setter `z3t(e,t,n=null){ag=t,r3t=n;let r=ig;ig=M3t(e)...}` (store `ig`, tag `ag`, identity `r3t`, transform `M3t`); 3p rule tables 831 -> 897 keyed entries (+93 keys, -27); 40 GrowthBook exports unchanged (bool `Y`, with-default `wg`, value `Sg`, keyed `zg`, readBool `Tg`, peekBool `Eg`); `managedConfigSchemas.js` 280 -> 287 `flatKey:`s (+`artifactsCertifiedQueriesEnabled`, `artifactsCertifiedQueriesPlugin`, `artifactsEmbeddedVideosEnabled`, `codeModeWithSandboxEnabled`, `disableSshTerminalPersistence`, `mcpScheduledTaskConnectorLimits`, `threadFolderAccessEnabled`). **GrowthBook flag catalog (`js/growthbook_overrides.js`):** **1,783** entries (1,759 quoted 6-10 digit literals; 28 dropped as non-flag/dead/3p `fetchedAs` aliases = 1,731 flags, + 52 key-only 3p rule entries carried over; vs the 1,803 template: +70 added, -90 removed, 3 of the removed being key-only 3p entries; `CATALOG_EXPECTED = 1783`). Added entries are tagged `(new in v19.39161.1)`. Two real reads that earlier audits had dropped as non-flags are now catalogued without that tag: `3782048744` (`Wan(id,!0)` terminal shell-integration sub-gate, next to `4044603026`/`3014178965`) and `2694827224` (chicago "Stop ends approvals" kill-switch, `Tg(id)!=="off"`). The remaining excluded literals are the 3p-table `remote:{fetchedAs:"..."}` aliases (`107159982`, `176975049`, `1073365766`, `1291550196`, `2598156407`, `2733938646`, `2956473989`, `3302890047`, `3890105377`), the filesystem magic `58465342`, the dead gate `312571861` and the hardware-buddy constant `2358734848`, plus size/mode/limit literals. Key-only 3p entries are carried forward, never added: 93 new 3p table keys appeared and none was catalogued, same as v19.28495.1. `enable_local_agent_mode.nim` 7 forced keys unchanged (the patch still applies; `chillingSlothLocal` now only an unlisted extra key). |
| v19.56994.1 | `vW()` | `Rlo(e)` | `Aso(e)` | **Update v19.39161.7 -> v19.56994.1; audited against v19.39161.7 (auto-released; registry `sW()`, merger `u4a(e)`, gate `s0a(e)`, supported const `eW`, same 243 registry and 66 override keys as v19.39161.1, 1,783 catalog entries).** Electron 45.7.0 -> 45.8.2, 1,197 -> 938 `index.chunk-*` files, Agent SDK `0.3.354` -> `0.3.355` (1 copy); registry/merger/store/readers/schema all in `index.chunk-dz27rgiq.js`. **Registry `vW()`:** 248 keys (+9, -4). Added: `backspaceShortcuts`, `prCallsNameHost`, `mcpCallAdmitted`, `appMessagesInBypass` (plain supported const `pW`), `unsendWhenBound` (flag `1463346175`), `granitePlover` (static unavailable; merger gate `V0a()` = `Y("3736911860")&&DP()&&!Tb()&&!yp()&&!CP()`, previews on SSH and WSL hosts, no platform check in `V0a`), and three that are **compiled off**: `copperPlover` (`LU(){return!1}`), `linenTower` (`Alo(yW("linenTower",t2a))` with `t2a(){return"none"}`, which maps to unavailable; it would hold the display awake and lock the screen while Code works) and `purringThimble` (static unavailable; the launch-time copy `$co()` sets it from `N8a=()=>!1`). Removed: `quietPenguin` (0 hits in the bundle and in ion-dist; it was `s0a(s2a)`, unavailable in every packaged build), `fabledGlacier`, `fabledGlacierSets`, `ccdStartsOnIntent` (flag `1282252907` is gone too). Changed: `ccdGitEngine` and `sessionPrOwnership` went from merger entries behind `959099749` to the plain supported const (that flag is gone), `startHookFailures` lost its flag `1799993710`, `unsendKeepsOtherWork` lost its gate. Compiled off through a gate function that returns `!1`: `ccdProtectionHistory`, `copperPlover`, `duskyPlover`, `hushedHeron`, `iosSimulatorDuo`, `lowDataDownloadPause`, `movedMenuKeys`, `opalNewt`, `simulatorSessionScope`, `wslRoutines`; `callsSkipVideoEncoders` is a static `{status:"unavailable"}`. Async merger `Rlo(e)`: **shape unchanged**, return `return await Tro(),nW()!==Ve&&bW()&&xW(),{...vW(),...Be}}`, exactly one match for `,{...vW(),...Be}}`; **64 override keys** (+`granitePlover`; -`ccdStartsOnIntent`, `ccdGitEngine`, `sessionPrOwnership`). `enable_local_agent_mode.nim` failed with "0 registry-verified matches" only because it recognised the registry by its `quietPenguin:` key; the other keys that sit in the first 4,000 characters of `vW()` are `nativeQuickEntry` (offset 82), `chillingSlothFeat` (1695), `wakeScheduler` (2124) and `ccdPlugins` (3391). Production gate `Aso(e)` (`u.app.isPackaged?{status:"unavailable"}:e()`) now wraps only `wakeScheduler:Aso(alo)`. The features Zod schema (`.partial()`) holds the registry keys plus `louderPenguin`; of the keys the patch forces it lacked `quietPenguin` and `chillingSlothLocal`, so the patch no longer forces those two (five keys left; the registry is recognised by `chillingSlothFeat`, `ccdPlugins` and `computerUseRollout`). Store setter `k4t(e,t,n=null){pg=t,q2t=n;let r=fg;fg=S4t(e)...}` (store `fg`, tag `pg`, identity `q2t`, transform `S4t`); 3p rule tables 897 -> 910 keyed entries (+78, -65); 40 GrowthBook exports unchanged in number (bool `Y`, with-default `Mg`, value `Ag`, keyed `Jg`, readBool `Ng`, peekBool `Pg`, observe `Dg`; dotted `.qun`/`.Jun`/`.Hun`/`.Wun`/`.cdn`); `managedConfigSchemas.js` 287 -> 293 `flatKey:`s (+`allowUncheckedShellCommands`, `artifactsLiveSharingEnabled`, `deviceSharingEnabled`, `keepMirrorPreviews`, `mcpAlwaysAllowOnToolChange`, `modelAutoPickEnabled`, `screenThemesEnabled`, `strictPluginOnlyCustomization`, `voiceModeDefaultSpeed`; -`allowOptionalClientAuth`, `chatAdvancedFileAnalysisEnabled`, `sessionRetentionHold`). **Quick write on Wayland has an upstream gate now:** `j0a(){return A0a()&&!yp()&&O0a()!==null&&(!X_()||Y("3834698282"))}` (`X_` = Wayland session), and the registry status also needs `P0a()` on Wayland: GNOME 46 to 50 through the native `sableOtterGnomeVersion`, or KDE through the portal check `kin()`. **GrowthBook flag catalog (`js/growthbook_overrides.js`):** **1,761** entries (1,751 quoted 6-10 digit literals; 30 dropped as non-flag/dead/3p `fetchedAs` aliases = 1,721 flags, + 40 key-only 3p rule entries carried over; vs the 1,783 template: +94 added, -116 removed, 12 of the removed being key-only 3p entries; `CATALOG_EXPECTED = 1761`). The excluded literals are the 28 of v19.39161.1 plus `900000` (`CLAUDE_STREAM_IDLE_TIMEOUT_MS`) and `1200000` (`CLAUDE_CODE_RETRY_WATCHDOG_MAX_WAIT_MS`). Added entries are tagged `(new in v19.56994.1)`; key-only 3p entries are carried forward, never added. |
| v20.3155.1 | `gP()` | `MZa(e)` | `vYa(e)` | **Update v19.56994.1 -> v20.3155.1; audited against v19.56994.1.** Electron 45.8.2 unchanged, 938 -> 961 `index.chunk-*` files, Agent SDK `0.3.355` -> `0.3.358` (1 copy); registry/merger/store/readers/schema all in `index.chunk-gd52z8pv.js`. **Registry `gP()` (was `vW()`; supported const `sP`, was `pW`; launch-time copy `qXa()`, was `$co()`; production gate `vYa(e)`, was `Aso(e)`, `u.app.isPackaged?{status:"unavailable"}:e()`):** 251 keys (+4, -1). Added: `briskSamphire` (`_P("briskSamphire",gRa)?sP:{status:"unavailable"}`, `gRa(){return W_("briskSamphireLatched")&&N().type!=="3p"}`: Chromium Global Privacy Control, latched flag `2978913394` plus the `briskSamphireEnabled` setting, no platform check), `briskSamphireInPages` (`gRa()&&NOr()?{status:"unsupported",...}:gRa()&&bRa()?sP:{status:"unavailable"}`; `NOr(){return!1}` so the first branch is dead, and `bRa()` reads a command-line switch, so it is off unless the switch is passed), `copperLarkJ` (`Ksr()?sP:{status:"unavailable"}`, `Ksr(){return Gsr()&&(!Hsr()||n8())}` = claude.ai host is https or the app's own origin, no platform check) and `sshReopenAtLaunch` (plain `sP`). `copperLarkA` changed from `Iso()` (host is https) to `Wsr()?sP:{status:"unavailable"}` (`Wsr(){return t8()||Hsr()&&n8()}`), still no platform check. Removed: `claudeDesignWindow` (was plain `pW`; 0 hits left in the bundle). **None of the four new keys is compiled off on Linux**; the constant-`{status:"unavailable"}` set is unchanged at 61 keys. Async merger `MZa(e)`: **shape unchanged**, return `return await PKa(),XN()!==Ve&&vP()&&yP(),{...gP(),...Be}}`, exactly one match for `,{...gP(),...Be}}`; **64 override keys, identical set** (no key added or removed). The features Zod schema (`.partial()`) gained the same four keys and lost `claudeDesignWindow`, and still holds the five keys `enable_local_agent_mode.nim` forces (`louderPenguin`, `chillingSlothFeat`, `ccdPlugins`, `computerUse`, `computerUseRollout`; registry recognised by `chillingSlothFeat`, `ccdPlugins`, `computerUseRollout`). Store setter `SYt(e,t,n=null){gg=t,BJt=n;let r=hg;hg=hYt(e);...}` (store `hg`, tag `gg`, identity `BJt`, transform `hYt`); 40 GrowthBook exports unchanged in number (bool `Y`, with-default `Fg`, value `Ng`, keyed `Zg`, readBool `Ig`, peekBool `Lg`, observe `Ag`; dotted `.Wmn`/`.Gmn`/`.zmn`/`.Vmn`/`.ahn`/`.thn`/`.Xmn`). 3p rule tables 910 -> 1,027 keyed entries (+117, -1 `1590565993`): the new entries use rule kinds `follows` (conditions `notUnderHipaa`, `sessionHostOpensPages`, `noSessionHost`, `projectPagesOpen`), `when` (`selfHostedSessions`, `builtinBrowserEnabled`) and `computed` (roles `sessionHostDeviceCopies`, `sessionHostArtifactFolders`, `sessionHostSensitiveTopics`), i.e. the self-hosted session host and HIPAA work; they are table-only keys, not store reads. `managedConfigSchemas.js` 293 -> 300 `flatKey:`s (+`artifactsDeviceAccessEnabled`, `artifactsMotionRecordingEnabled`, `artifactsPublicLibrariesEnabled`, `conversationCopiesOnDevicesEnabled`, `organizationUnderHipaa`, `sensitiveTopicsInMemoryEnabled`, `skipApprovalsEnabled`; none removed). Linux notes: `computerUse` is now `AXa()` and still reads `$_()` (Wayland needs the portal) and flag `3676943315`; Quick write gate `3834698282` still in the bundle once and the Quick Entry registry keys (`nativeQuickEntry`, `quickEntryDictation`, `quickEntryGlobalShortcut`) still present; deep-link handler check `Jza()` has Linux reasons `app_linux_unlisted` / `app_linux_unchecked` behind flag `600735300`. **GrowthBook flag catalog (`js/growthbook_overrides.js`):** **1,757** entries (1,748 quoted 6-10 digit literals; 31 excluded as non-flag/3p `fetchedAs` aliases = 1,717 flags, + 40 key-only 3p rule entries carried over; vs the 1,761 template: +11 added, -15 removed, all 15 removed ones were call-site flags; `CATALOG_EXPECTED = 1757`). The excluded literals are the 29 of v19.56994.1 that still exist plus the new `fetchedAs` aliases `1026100106` (of `2341943909`) and `2812491835` (of `3595333972`); `1073365766`, an old alias, is gone. Added entries are tagged `(new in v20.3155.1)`: `458905586`/`1628414152` Code fast mode, `1031618272` other-account resume confirmation kill-switch, `1170977981` Documents server retirement notice, `1390721987` incognito URL reload, `1530044824` Chrome form tools `laterSaveOn`, `1649898192` INERT (`qza()` returns `!1`), `2928291075` late-renderer watchdog, `2978913394` `briskSamphireLatched`, `3856863137` Cowork VM network counters, `3991431456` SSH getter. No flag any patch forces or matches is gone (each of `1916550538`, `2701212339`, `3676943315`, `3834698282`, `4059587315`, `4116586025`, `4293378213`, `947159281`, `2486083521`, `3371831021`, `3808318891` is still in the bundle). Key-only 3p entries are carried forward, never added. |
| v20.10192.0 | `yP()` | `sio(e)` | `Kto(e)` | **Update v20.3155.2 -> v20.10192.0; audited against v20.3155.2 (registry `gP()`, merger `TZa(e)`, gate `dYa(e)`, supported const `sP`; the v20.3155.1 row's names `gP`/`MZa`/`vYa` were already re-minified in v20.3155.2).** Electron 45.8.2 unchanged, Agent SDK `0.3.358` (1 copy), 960 -> 993 `index.chunk-*` files. **Registry `yP()` (was `gP()`; supported const `lP`, was `sP`; production gate `Kto(e)`, was `dYa(e)`, `u.app.isPackaged?{status:"unavailable"}:e()`):** 251 keys (+1, -1). Added: `vmApartFromTasks:kno()` (`kno(){let e=pP(fP);return Ono(e)&&gP(fP).status==="supported"?e:{status:"unavailable"}}`: the yukonSilver-style VM status re-reported only when it is unsupported for a VM reason and the host-CLI route (`keepsSessionCliOnHost()`) is supported; `Ono(e)` excludes only `unknown`, `virtualization_entitlement_missing`, every `disabled_by_*` code and `msix_required` outside an MSIX build, so the Linux codes (`virtualization_tools_missing`, `virtualization_not_available`, `kvm_permission_denied`, `vhost_vsock_*`) pass like the Windows ones (`hcs_not_available`); no platform check, no flag. Of the two `keepsSessionCliOnHost()` definitions one returns `!0` and one `!1`. On Linux this means: where the deployment keeps the session CLI on the host and QEMU or KVM is missing, tasks run without the VM as before and the page can now show the VM reason next to them, with the install command from `fix_cowork_install_hint_linux`). Removed: `bootstrapConfig` (was plain `sP`; 0 hits left in the bundle). **None of the capability keys changed gate shape**: the 16 entries whose text differs only lost a pair of parentheses around the arrow (`_P("k",(()=>x))` became `bP("k",()=>x)`). The constant-`{status:"unavailable"}` set is unchanged at 61 keys; the keys compiled off through a gate function that returns `!1` are the same set as in v20.3155.2 (`briskSamphireInPages`, `ccdProtectionHistory`, `copperPlover`, `duskyPlover`, `gentleQuince`, `hushedHeron`, `lowDataDownloadPause` through `fBr(){return!1}`, `movedMenuKeys`, `opalNewt`; `iosSimulatorDuo`, `simulatorSessionScope` and `wslRoutines` are plain `{status:"unavailable"}` entries and counted in the 61). The production gate `Kto(e)` wraps `wakeScheduler:Kto(Oro)` and the `framebufferPreview` helper `yro()` (flag `1928275548`), as before. Async merger `sio(e)` (was `TZa(e)`): **shape unchanged**, return `return await u$a(),QN()!==Ve&&xP()&&SP(),{...yP(),...Be}}`, exactly one match for `,{...yP(),...Be}}`; **64 override keys, identical set**. The features Zod schema (`.partial()`, 248 keys) swapped `bootstrapConfig` for `vmApartFromTasks` and still holds the five keys `enable_local_agent_mode.nim` forces (`louderPenguin`, `chillingSlothFeat`, `ccdPlugins`, `computerUse`, `computerUseRollout`). The patch's registry check (callee body within 4000 characters, no `function ` keyword inside) still verifies exactly one match, but with little margin: `computerUseRollout:` now sits at offset 3794 of the 4001-character slice (3783 in v20.3155.2), so about 200 characters of growth before it would make the patch fail with "0 registry-verified matches". Store setter `TXt(e,t,n=null){gg=t,UYt=n;let r=hg;hg=vXt(e);...}` (store `hg`, tag `gg`, identity `UYt`, transform `vXt`; was `TYt`/`fg`/`pg`/`UJt`/`vYt`); GrowthBook exports 40 -> 39 (`withGateRefresh` is gone from the export map and has no other occurrence; bool `Y`, with-default `Fg`, value `Ng`, keyed `Zg`, readBool `Ig`, peekBool `Lg`, observe `Ag`; was `Mg`/`Ag`/`Jg`/`Ng`/`Pg`/`Dg`). 3p rule tables 1,027 -> 1,073 keyed entries (+56, -10: `281119543`, `585138862`, `813757026`, `946906869`, `1132134114`, `1190895023`, `1671536203`, `2789020031`, `3283320740`, `3399799647`; table-only keys, not store reads; `1591523231` keeps its `forced:false` entry after its read site was removed). `managedConfigSchemas.js` 300 -> 307 `flatKey:`s (+`autoModeByDefault`, `builtinBrowserSignInCodesEnabled`, `deniedModels`, `incognitoChatsEnabled`, `locationMetadataEnabled`, `rateChatsEnabled`, `speechVocabulary`; none removed). Linux notes: `computerUse` is `aro()` and still reads flag `3676943315` and the Wayland portal check `$_()`; Quick write gate `3834698282` still in the bundle once as a hoisted const (`MHa`) next to `4059587315`; Quick Entry registry keys (`nativeQuickEntry`, `quickEntryDictation`, `quickEntryGlobalShortcut`) still present; deep-link reasons `app_linux_unlisted` / `app_linux_unchecked` still behind flag `600735300`. **Hex/quoted numeric keys (minifier change):** see the preamble; the first decimal-only sweep showed 161 "gone" IDs of which 141 were this artifact. **GrowthBook flag catalog (`js/growthbook_overrides.js`):** **1,753** entries (1,713 read from the store + 40 key-only 3p rule entries carried over; vs the 1,757 template: +14 added, -18 removed; `CATALOG_EXPECTED = 1753`). Excluded literals: 10 `fetchedAs` aliases (`107159982`, `176975049`, `1026100106`, `1291550196`, `2598156407`, `2733938646`, `2812491835`, `2956473989`, `3302890047`, `3890105377`), the filesystem magic `58465342`, the hardware-buddy constant `2358734848`, the dead gate `312571861` and two new dead gates: `574954405` (CCD command memory stop, `d=()=>!i1()||...` with `i1=()=>!1`, so the flag is never read) and `3115158237` (Cowork VM idle-renewal footprint check, reachable only through `tfl()&&...` with `tfl(){return!1}`), plus mode/size/limit literals. Added entries are tagged `(new in v20.10192.0)`: SSH remote-server switches `208534130` (CLI args into the environment, Claude Code 2.1.343+), `1935856047`, `4175314983`, `4213267285`, `2486965547` (SFTP follow), `1985815194` (host key by terminal settings; also a 3p remote key) and `3320762788` (plugins sent to the SSH host before a start); Auto-fix event details `2621394872` (thread_id) and `3854701114` (reply-target comment id), both default ON; `2926045229` (Cowork VM guest swap off; 3p remote key); `3035466524` (WSL terminals, Windows only); `3205530151` (Code sandbox filesystem deny paths); `4142694868` (host-session send stand-in); `4263520951` (browser pane holdsPress check kill-switch). Removed (call site gone from the bundle): `133902057` (CCD sessions API v2 is now unconditional `/v1/code/sessions`), `281119543` (ccd_boot_waits_for_initialize_killswitch), `770567414` (VM client pipe routing, Windows; always persistent-pipe-first now), `846011898` (session_crons capture), `946906869` (Quick Entry payload path: the flag-OFF branch, which waits for the main view with a deadline ("open chat" / "new chat", `XPl`), is now unconditional and the flag-ON shortcut `$5l`/`e7l` is gone; no patch of ours references it), `1071621709`, `1132134114` (Cowork VM start option; `vm_hyperv_timer` is passed unconditionally), `1591523231` (memory-pressure stop hold), `1671536203`, `2060327138` (CU win32 background key places), `2120938695` and `2775659810` (chicago kill-switches), `2390437462`, `2789020031`, `3067450245`, `3283320740` (`saveBeneathRootDisabled`), `4153934152` (`CLAUDE_CODE_SKIP_PRECOMPACT_LOAD`) and the stale `4002574122` (umber-finch telemetry; already absent from v20.3155.2 and v20.10192.0, missed by earlier audits). No flag any patch forces or matches is gone (`2486083521`, `3371831021`, `3808318891`, `3834698282`, `4293378213` are only mentioned in patch comments and are all still in the bundle; `2486083521` and `3371831021` are catalogued). Key-only 3p entries are carried forward, never added. |
| v20.12914.0 | `mP()` | `Kco(e)` | `Moo(e)` | **Update v20.10192.1 -> v20.12914.0; audited against v20.10192.1 (same names as the v20.10192.0 row: registry `yP()`, merger `sio(e)`, gate `Kto(e)`, supported const `lP`).** Electron 45.8.2 unchanged (`usr/lib/claude-desktop/version`), 993 -> 1,010 `index.chunk-*` files. **Registry `mP()` (was `yP()`; supported const `iP`, was `lP`; production gate `Moo(e)`, was `Kto(e)`, still `u.app.isPackaged?{status:"unavailable"}:e()`):** 250 keys (-1, +0). No key added. Removed: `simulatorDeviceModels` (was `{status:"unavailable"}` in the registry, `CP(()=>bP("simulatorDeviceModels",Ato))` in the capability list, `we` in the merger's override object and `F()` in the Zod schema; 0 hits left in the bundle, 4 in v20.10192.1). Every other key is shape-identical to v20.10192.1 once minified names are normalised, with one exception: `copperLarkB` was `$to()` (`wlr()?lP:{status:"unavailable"}`, with `wlr(){return t8()||Clr()}`) and is now inlined as `Mvr()?iP:{status:"unavailable"}` with `Mvr(){return gx()||Avr()}` and `Avr=()=>Dvr()&&(Qv()||Kh())`: the condition gained `||Kh()` (the same shape as `copperLarkA` / `copperLarkJ`; not Linux-specific, not a platform check). The keys compiled off through a gate that returns `!1` (`ccdProtectionHistory`, `copperPlover`, `hushedHeron`, `movedMenuKeys`, `opalNewt`) are unchanged. Async merger `Kco(e)` (was `sio(e)`): shape unchanged, return `return await Zro(),qN()!==Be&&gP()&&_P(),{...mP(),...ze}}`, exactly one match for `,{...mP(),...ze}}`; **63 override keys** (was 64: `simulatorDeviceModels` gone, no key added). The features Zod schema (`.partial()`) 248 -> 247 keys and still holds the five keys `enable_local_agent_mode.nim` forces (`louderPenguin`, `chillingSlothFeat`, `ccdPlugins`, `computerUse`, `computerUseRollout`). The patch's registry look-up body is now about 10,205 characters long with `computerUseRollout:` at offset 3820 (3794 in v20.10192.0); the patch's window is 12,000 characters bounded by the next `function `, so there is no margin problem. `computerUse` is `Wso()` and still reads flag `3676943315` (`Y("3676943315")`) plus the Wayland portal check. Store setter `$Zt(e,t,n=null){mg=t,hZt=n;let r=pg;pg=KZt(e);...}` (store `pg`, tag `mg`, identity `hZt`, transform `KZt`; was `TXt`/`hg`/`gg`/`UYt`/`vXt`); GrowthBook exports 39 -> 39 (same export names; bool `Y`, with-default `jg`, value `kg`, keyed `qg`, readBool `Mg`, peekBool `Ng`, observe `Eg`, onChange `Tg`; was `Y`/`Fg`/`Ng`/`Zg`/`Ig`/`Lg`/`Ag`/`kg`). **GrowthBook flag catalog (`js/growthbook_overrides.js`):** **1,753** entries, unchanged (`CATALOG_EXPECTED = 1753`; all 1,753 are still in the bundle). The sweep (every quoted 6-10 digit literal + decimal and hex numeric keys) gave +15 / -0 raw IDs versus v20.10192.1 and none of them is a store read: `406999697`, `657228709` and `871380730` are hash-keyed telemetry scrub-table keys (`{406999697:["category"],871380730:["look"],bf40188cc:["deploy_code"],...}`; their 9-digit hex hash happens to be all digits, not GrowthBook IDs), and `76386936`, `611952283`, `664638906`, `783537517`, `795328840`, `1010922101`, `1036121367`, `1849200777`, `1855926768`, `1993535235`, `2613773894`, `3813547106` occur only as 3p rule-table keys (`{rule:"always"|"when"|"follows"|"computed"}`; key-only entries are never added). 3p rule-table keys 1,073 -> 1,092 (+19, -0: those 12, plus `1025831813`, `1098324511`, `1293752385`, `2451537616`, `2519504084`, `3768120067`, `3920548810`, which were already catalogued). New rule roles `sessionHostTakesMoves`, `localProjectsTakeMoves`, `projectsTakeMoves` and new condition `fileMentionsOffered` (`!!e.fileMentions&&!e.mayBeUnderHipaa`), all for self-hosted session hosts in 3p. Read-site counts changed without a meaning change for `706068684` (+1 read, turn-complete notification), `1098324511` (+1, now also `t.dJn().type==="3p"&&...` in the cowork path), `2019751727` (+1, SSH connectsInBackground) and `2113183072` / `2292018128` (-1 each, a shared array literal is gone). Excluded literals as in v20.10192.0 (the 10 `fetchedAs` aliases, `58465342`, `2358734848`, the dead gates `312571861` (`applies:()=>!1`), `574954405` (`X_=()=>!1` short-circuits it) and `3115158237` (`Zvl` is only reachable through `Kvl()&&`, `Kvl(){return!1}`), plus mode/size/limit literals). No flag any patch forces or matches is gone. `managedConfigSchemas.js` 307 -> 310 `flatKey:`s (counted, names not audited here). |
