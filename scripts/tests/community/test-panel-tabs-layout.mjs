#!/usr/bin/env node
// Unit tests for js/panel_tabs_upstream.js (switches upstream's side panel to its own
// tabbed mode). Bare VM context with a fake DOM, fake React fibers and fake stores.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SRC = readFileSync(join(ROOT, "js", "panel_tabs_upstream.js"), "utf8");
let pass = 0, fail = 0;
const ok = (cond, name) => {
  if (cond) { pass++; console.log("  ok   " + name); }
  else { fail++; console.log("  FAIL " + name); }
};

function makeStore(initial) {
  let state = { tileLayout: { root: { kind: "tile", tileId: "chat" } }, sidePanelServed: false, sidePanelTabbed: false, ...initial };
  const calls = [];
  return {
    calls,
    getState: () => state,
    setState: (patch) => { calls.push(patch); state = { ...state, ...patch }; },
    subscribe: () => () => {}
  };
}

function fiberChain(depthBeforeProvider, providerProps) {
  let top = { memoizedProps: providerProps, return: null };
  let f = top;
  for (let i = 0; i < depthBeforeProvider; i++) f = { memoizedProps: { className: "x" + i }, return: f };
  return f;
}

function node(attrs, fiber) {
  const n = { attrs };
  if (fiber) n["__reactFiber$abc123"] = fiber;
  return n;
}

function makeEnv({ nodes = [], prefEnabled = null } = {}) {
  const warns = [];
  const intervals = [];
  const intervalSpecs = [];
  const observers = [];
  const document = {
    body: {},
    querySelectorAll: () => nodes,
    querySelector: (sel) => (sel === "[data-pane-root]" ? nodes.find((n) => n.attrs.pane) || null : null)
  };
  const window = {};
  if (prefEnabled !== null) window.cdbTabs = { state: () => Promise.resolve({ ok: true, enabled: prefEnabled }) };
  function FakeMutationObserver(cb) {
    const rec = { cb, observed: 0, disconnected: 0 };
    observers.push(rec);
    this.observe = () => { rec.observed++; };
    this.disconnect = () => { rec.disconnected++; };
  }
  const ctx = {
    window, document,
    console: { warn: (m) => warns.push(String(m)), log() {} },
    setInterval: (fn, ms) => {
      intervals.push(fn);
      intervalSpecs.push({ fn, ms, cleared: false });
      return intervals.length;
    },
    clearInterval: (id) => {
      if (intervalSpecs[id - 1]) intervalSpecs[id - 1].cleared = true;
    },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    MutationObserver: FakeMutationObserver,
    WeakSet, Promise
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return { ctx, api: window.__cdbTabsUpstream, warns, intervals, intervalSpecs, observers };
}

const flush = () => new Promise((r) => setImmediate(r));

console.log("[1] store discovery");
{
  const store = makeStore();
  const env = makeEnv({ nodes: [node({ pane: true }, fiberChain(12, { value: { sidePaneStore: store, other: 1 } }))] });
  ok(env.api && typeof env.api.start === "function", "module exposes window.__cdbTabsUpstream");
  const found = env.api.findStores();
  ok(found.length === 1 && found[0] === store, "finds the side-pane store through a provider's value 12 hops up");
}
{
  const store = makeStore();
  const env = makeEnv({ nodes: [node({}, fiberChain(0, { store }))] });
  ok(env.api.findStores().length === 1, "finds a store passed directly as a prop");
}
{
  const decoy = { getState: () => ({ count: 1 }), setState() {} };
  const env = makeEnv({ nodes: [node({}, fiberChain(3, { value: decoy }))] });
  ok(env.api.findStores().length === 0, "ignores a store-shaped object without sidePanelTabbed/tileLayout");
}
{
  const store = makeStore();
  const shared = fiberChain(4, { value: store });
  const env = makeEnv({ nodes: [node({}, shared), node({ pane: true }, { memoizedProps: {}, return: shared })] });
  ok(env.api.findStores().length === 1, "two anchors in the same session yield ONE store");
}
{
  const store = makeStore();
  const env = makeEnv({ nodes: [node({}, fiberChain(310, { value: store }))] });
  ok(env.api.findStores().length === 0, "the walk is bounded (a provider 310 hops up is not reached)");
}

console.log("[2] switching to tabbed mode");
{
  const store = makeStore();
  const env = makeEnv({ nodes: [node({ pane: true }, fiberChain(2, { value: store }))] });
  env.api.start({ force: true });
  const s = store.getState();
  ok(s.sidePanelTabbed === true && s.sidePanelServed === true, "sets sidePanelTabbed and sidePanelServed together");
  ok(store.calls.length === 1, "one setState, with nothing else in it");
  ok(JSON.stringify(store.calls[0]) === '{"sidePanelTabbed":true,"sidePanelServed":true}', "the write touches only those two fields");
  ok(s.sidePanelHidesEmpty === undefined, "sidePanelHidesEmpty is left to upstream (the empty panel shows the launcher)");
  env.api.sweep(); env.api.sweep();
  ok(store.calls.length === 1, "later sweeps are a no-op on a store already switched");
  ok(env.warns.some((w) => w === "[cdb-tabs] flipped: switched the side panel to upstream's tabbed mode"), "logs the switch once under [cdb-tabs]");
  ok(env.api.state().enabled === true && env.api.state().flipped === 1, "state() reports enabled and one switched store");
}
{
  const a = makeStore(), b = makeStore();
  const nodes = [node({ pane: true }, fiberChain(1, { value: a }))];
  const env = makeEnv({ nodes });
  env.api.start({ force: true });
  nodes.push(node({}, fiberChain(1, { value: b })));
  env.api.sweep();
  ok(a.getState().sidePanelTabbed && b.getState().sidePanelTabbed, "a store that appears later (new session or window) is switched too");
}
{
  const native = makeStore({ sidePanelTabbed: true, sidePanelServed: true });
  const env = makeEnv({ nodes: [node({ pane: true }, fiberChain(1, { value: native }))] });
  env.api.start({ force: true });
  ok(native.calls.length === 0, "a store upstream already runs tabbed is never written");
  ok(env.warns.some((w) => /^\[cdb-tabs\] native: .*already runs tabbed mode/.test(w)), "and that is logged once, so the patch can be retired");
}
{
  const popout = makeStore({ hasSidePanes: false });
  const env = makeEnv({ nodes: [node({ pane: true }, fiberChain(1, { value: popout }))] });
  env.api.start({ force: true });
  ok(popout.calls.length === 0, "a store with hasSidePanes:false (popout/project thread) is never written");
  ok(env.warns.length === 0, "and emits no native or store-missing warning");
  ok(env.api.state().flipped === 0, "state().flipped stays 0");
}

console.log("[3] the Settings switch");
{
  const store = makeStore();
  const env = makeEnv({ nodes: [node({ pane: true }, fiberChain(1, { value: store }))], prefEnabled: false });
  env.api.start();
  await flush();
  ok(store.calls.length === 0, "switch OFF: the store keeps upstream's tiled mode");
  ok(env.api.state().enabled === false, "state() reports disabled");
  ok(env.intervalSpecs.length === 1 && env.intervalSpecs[0].ms === 5000, "switch OFF: only the 5000ms pref poll is registered");
  ok(env.observers.length === 0, "switch OFF: no MutationObserver is attached");
}
{
  const store = makeStore();
  const env = makeEnv({ nodes: [node({ pane: true }, fiberChain(1, { value: store }))], prefEnabled: true });
  env.api.start();
  await flush();
  ok(store.getState().sidePanelTabbed === true, "switch ON (read through window.cdbTabs.state()): tabbed mode");
  ok(env.observers.length === 1 && env.observers[0].observed === 1 && env.observers[0].disconnected === 0, "switch ON: attaches one MutationObserver");
  ok(env.intervalSpecs.some((s) => s.ms === 1500 && !s.cleared), "switch ON: starts the 1500ms sweep timer");
}
{
  const store = makeStore();
  const env = makeEnv({ nodes: [node({ pane: true }, fiberChain(1, { value: store }))] });
  env.api.start();
  await flush();
  ok(store.calls.length === 0, "no cdbTabs bridge at all: nothing happens");
}
{
  let on = true;
  const store = makeStore();
  const env = makeEnv({ nodes: [node({ pane: true }, fiberChain(1, { value: store }))] });
  env.ctx.window.cdbTabs = { state: () => Promise.resolve({ enabled: on }) };
  env.api.start();
  await flush();
  on = false;
  env.intervals[0]();
  await flush();
  ok(store.calls.length === 1 && store.getState().sidePanelTabbed === true, "switching OFF live does not write the store back");
  ok(env.warns.some((w) => /^\[cdb-tabs\] off: .*reload the window/.test(w)), "it logs that a reload returns the tiled layout");
  ok(env.observers.length === 1 && env.observers[0].disconnected === 1, "switching OFF live disconnects the MutationObserver");
  ok(env.intervalSpecs.some((s) => s.ms === 1500 && s.cleared), "switching OFF live clears the 1500ms sweep timer");
}

console.log("[4] degraded paths");
{
  const env = makeEnv({ nodes: [node({ pane: true }, fiberChain(3, { className: "no store here" }))] });
  env.api.start({ force: true });
  ok(env.warns.some((w) => /^\[cdb-tabs\] store-missing: .*no side-pane store was found/.test(w)), "a mounted pane without a findable store warns once (the anchor moved)");
}
{
  const env = makeEnv({ nodes: [] });
  let threw = false;
  try { env.api.start({ force: true }); env.api.sweep(); } catch (e) { threw = true; }
  ok(!threw && env.warns.length === 0, "no Code session in the page: silent no-op");
}
{
  const throwing = { getState() { throw new Error("boom"); }, setState() {} };
  const env = makeEnv({ nodes: [node({}, fiberChain(1, { value: throwing }))] });
  let threw = false;
  try { env.api.findStores(); } catch (e) { threw = true; }
  ok(!threw, "a getState that throws is skipped, not fatal");
}
{
  const env = makeEnv({});
  vm.runInContext(SRC, env.ctx);
  ok(env.ctx.window.__cdbTabsUpstream === env.api, "evaluating the module twice keeps the first instance");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
