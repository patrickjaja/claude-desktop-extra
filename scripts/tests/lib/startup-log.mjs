/*
 * startup-log.mjs - shared checks for the injected head scripts that log while the bundle loads.
 *
 * globalThis.__cdbDiag (claude-patches.log) is defined inside upstream's "ready" handler and the
 * official build discards the console, so a line written straight away at load is lost. Each script
 * queues such lines until the sink exists. startupLogChecks() runs one script in a vm context with a
 * fake console, fake timers and an app.whenReady() the check controls, and pins that delivery.
 */
import { createRequire } from "node:module";
import vm from "node:vm";

const nodeRequire = createRequire(import.meta.url);
const tick = () => new Promise((r) => setImmediate(r));
export const LOG_CAP = 500;

/**
 * Load `source` and return its log state. `electron()` builds the fake electron module (its `app`
 * gets whenReady here unless `noReady`); `proc` is merged into the fake process.
 */
export function bootScript({ source, electron, proc }, { sinkAtStart, noReady } = {}) {
  const sink = [], con = [], warned = [], timers = [];
  let fireReady;
  const readyP = new Promise((r) => { fireReady = r; });
  const el = electron();
  el.app = { ...el.app };
  if (!noReady) el.app.whenReady = () => readyP;
  const put = (list) => (...a) => { list.push(a.join(" ")); };
  const ctx = {
    require: (m) => (m === "electron" ? el : nodeRequire(m)),
    process: { platform: "linux", env: {}, getuid: () => 1000, ...proc },
    console: { log: put(con), warn: (...a) => { put(con)(...a); put(warned)(...a); } },
    setTimeout: (f) => timers.push(f), clearTimeout() {},
    URL,
  };
  vm.createContext(ctx);
  const addSink = () => { ctx.__cdbDiag = put(sink); };
  if (sinkAtStart) addSink();
  vm.runInContext(source, ctx);
  const runTimers = () => { timers.splice(0).forEach((f) => f()); };
  // Upstream defines the sink in its own "ready" listener, which can run after the whenReady()
  // callback: `lateSink` adds it between that callback and the timers it started.
  const ready = async ({ lateSink } = {}) => {
    fireReady();
    await tick();
    if (lateSink) addSink();
    runTimers();
  };
  return { ctx, el, sink, con, warned, addSink, runTimers, ready };
}

/**
 * `startup`: patterns the load must log, in this order; `absent`: one it must not log.
 * `trigger(b, n)` makes the booted script write one run-time line, `line(n)` is the text it contains.
 */
export async function startupLogChecks(ok, { label, startup, absent, trigger, line, ...script }) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const say = (t) => label + ": " + t;

  // What this load has to say, taken from a run whose sink is there from the start.
  const direct = bootScript(script, { sinkAtStart: true });
  const want = [...direct.sink];
  let at = -1;
  const ordered = startup.every((re) => { at = want.findIndex((l, i) => i > at && re.test(l)); return at >= 0; });
  ok(ordered && direct.con.length === 0, say("a load with the sink present logs its lines straight to it"), JSON.stringify(want));

  if (absent) ok(!want.some((l) => absent.test(l)), say("the load does not log " + absent), JSON.stringify(want));
  const styled = want.filter((l) => l.startsWith("%c") || l.includes("font-weight"));
  ok(styled.length === 0, say("no line carries console styling"), JSON.stringify(styled));

  const b = bootScript(script);
  ok(b.con.length === 0, say("nothing goes to the discarded console while the bundle loads"), JSON.stringify(b.con));
  await b.ready({ lateSink: true });
  ok(same(b.sink, want) && b.con.length === 0, say("after ready the load's lines are in the sink, once and in order"),
    JSON.stringify([b.sink, b.con]));
  trigger(b, 1);
  ok(b.sink.length === want.length + 1 && b.sink.at(-1).includes(line(1)),
    say("a run-time line goes straight through"), JSON.stringify(b.sink.slice(want.length)));

  const e = bootScript(script);
  e.addSink();
  await e.ready();
  ok(same(e.sink, want) && e.con.length === 0, say("...and so they are when the sink came before the ready callback"),
    JSON.stringify([e.sink, e.con]));

  const n = bootScript(script);
  n.addSink();
  trigger(n, 1);
  ok(n.sink.length === want.length + 1 && same(n.sink.slice(0, want.length), want) && n.sink.at(-1).includes(line(1)),
    say("a line logged before the ready flush delivers the queued ones first"), JSON.stringify(n.sink));
  await n.ready();
  ok(n.sink.length === want.length + 1, say("...and the ready flush does not write them again"), "lines " + n.sink.length);

  const c = bootScript(script);
  await c.ready();
  trigger(c, 1);
  ok(c.con.length === want.length + 1 && same(c.con.slice(0, want.length), want) && c.con.at(-1).includes(line(1)),
    say("without a sink every line still reaches the console, once"), JSON.stringify(c.con));

  const r = bootScript(script, { noReady: true });
  r.addSink();
  r.runTimers();
  ok(same(r.sink, want), say("an app without whenReady() still gets the lines"), JSON.stringify(r.sink));

  const f = bootScript(script);
  const extra = LOG_CAP + 100;
  for (let i = 1; i <= extra; i++) trigger(f, i);
  await f.ready({ lateSink: true });
  ok(f.sink.length === LOG_CAP && same(f.sink.slice(0, want.length), want) &&
    f.sink.at(-1).includes(line(LOG_CAP - want.length)),
    say("the queue keeps the first " + LOG_CAP + " lines and no more"), "lines " + f.sink.length);
}
