/*
 * real-menu-rig.mjs - upstream's own menu code in headless Chromium, driven with real
 * key and mouse events over the DevTools protocol.
 *
 * The menu (React, Base UI) is imported from the pristine ion-dist copy, and the letter-key
 * handler is cut out of it. Both are found by content: file names carry a hash and every
 * name is minified anew with each release. A shape that no longer matches throws with the
 * name of the part, which means: read the new code and re-check what the feature relies on.
 *
 * What it proves is about the menu code bundled with the app; that the live claude.ai
 * header uses the same code is an inference.
 */
import http from "node:http";
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { join, basename } from "node:path";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ID = String.raw`([\w$]+)`;
const COMPONENT = String.raw`[ ,;]${ID}=[\w$]+\(function\(e,t\)\{`;

// Shapes read on v20.3155.2 in vendor-frame-D-57CNVp.js.
const PARTS = {
  createElement: String.raw`[ ,;]${ID}=[\w$]+\.createElement[,;]`,
  useState: String.raw`[ ,;]${ID}=[\w$]+\.useState[,;]`,
  createRoot: String.raw`[ ,;]${ID}=[\w$]+\.createRoot[,;]`,
  Root: String.raw`function ${ID}\(e\)\{let t=[^;{}]+;if\(t===null\)return [^;]+;let n=t\.Root;`,
  SubRoot: String.raw`function ${ID}\(e\)\{[^{}]+;let t=[^;{}]+;if\(t!==null\)\{let n=t\.SubmenuRoot;`,
  Trigger: String.raw`[ ,;]${ID}=[\w$]+\(function\(e,t\)\{let\{[^}]*openOnHover:[^}]*\}=e,(?:(?!function\(e,t\)).){0,200}throw Error\([\w$]+\(85\)\)`,
  Portal: String.raw`${COMPONENT}let\{keepMounted:n=!1,\.\.\.r\}=e,\{store:i,parent:a\}=`,
  Positioner: String.raw`${COMPONENT}let\{[^}]*positionMethod:[^}]*\}=e,\{store:v,virtualFocus:`,
  Popup: String.raw`${COMPONENT}let n=[\w$]+\(\)\?\.Popup\?\?`,
  Group: String.raw`${COMPONENT}let n=[\w$]+\(\)\?\.Group\?\?`,
  Item: String.raw`${COMPONENT}let n=[\w$]+\(e,t\);return n\.visible\?`,
  SubTrigger: String.raw`${COMPONENT}let n=[\w$]+\(e,t,"submenu-trigger"\);`,
  Separator: String.raw`${COMPONENT}let\{[^}]*\}=e;return [\w$]+\("div",e,\{state:\{orientation:i\},ref:t,props:[\w$]+\(\{role:"separator"`
};
// From the letter of a key event to the click on the row with that shortcut; read on
// v20.3155.2 in shared-26-7U12XN3i.js (za, pt, QO, LZ, gn, ct, aM, T_).
const LETTERS_HEAD = /function [\w$]+\(e\)\{return e\.ctrlKey\|\|e\.metaKey\|\|e\.altKey\?null:e\.key==="Backspace"/;
const LETTERS_TAIL = 'new MouseEvent("click",{bubbles:!0,cancelable:!0,view:e}))}}';
function cutLetters(text) {
  if (!text.includes(LETTERS_TAIL)) return null;
  const head = LETTERS_HEAD.exec(text), end = head ? text.indexOf(LETTERS_TAIL, head.index) : -1;
  return end < 0 || end - head.index > 4000 ? null : text.slice(head.index, end + LETTERS_TAIL.length);
}

/** Answers { menuFile, names, letters, handler } from the assets of a pristine ion-dist. */
export function findMenuCode(assets) {
  const files = readdirSync(assets).filter((f) => f.endsWith(".js"));
  const read = (f) => readFileSync(join(assets, f), "utf8");
  const menuFile = files.find((f) => /^vendor-/.test(f) && read(f).includes("SubmenuRoot")) || files.find((f) => { const s = read(f); return s.includes("SubmenuRoot") && s.includes(".createRoot"); });
  if (!menuFile) throw new Error("no chunk holds React and the menu");
  const text = read(menuFile), names = {};
  const exported = /^export\{([^{}]*)\}/.exec(text.slice(Math.max(0, text.lastIndexOf("export{"))));
  if (!exported) throw new Error("the menu chunk exports nothing");
  const out = new Map(exported[1].split(",").map((e) => { const [local, as] = e.split(" as "); return [local, as || local]; }));
  for (const [part, shape] of Object.entries(PARTS)) {
    const hits = [...text.matchAll(new RegExp(shape, "g"))].map((m) => m[1]).filter((n) => out.has(n));
    if (new Set(hits).size !== 1) throw new Error("menu part " + part + ": " + hits.length + " places fit its shape");
    names[part] = out.get(hits[0]);
  }
  const letterHits = files.map((f) => cutLetters(read(f))).filter(Boolean);
  if (letterHits.length !== 1) throw new Error("the letter-key handler: " + letterHits.length + " places fit its shape");
  const src = letterHits[0];
  const one = (what, re) => { const m = re.exec(src); if (!m) throw new Error("the letter-key handler: " + what + " not found"); return m[1]; };
  // What it takes from elsewhere: the text of a row, "is this a text field", "is this a
  // node", a synchronous render.
  const outside = [
    [one("the row's text", /\.some\(e=>([\w$]+)\(e\)\.trimStart\(\)\.toLowerCase\(\)\.startsWith\(t\)\)/), 'e=>{const c=e.cloneNode(true);c.querySelectorAll("[data-cds=Icon]").forEach(n=>n.remove());return c.textContent}'],
    [one("the text field test", /[\w$]+===null\?null:[\w$]+\?([\w$]+)\(e\.target\)\?null/), 'e=>/^(?:INPUT|TEXTAREA)$/.test(e.tagName)'],
    [one("the node test", /\.contains\(([\w$]+)\(e\.target\)\)/), "e=>e"],
    [one("the synchronous render", /stopPropagation\(\),([\w$]+)\(\(\)=>/), "f=>f()"]
  ];
  return {
    menuFile, names,
    handler: one("its entry", /function ([\w$]+)\(e\)\{[\w$]+\(e\.currentTarget,[\w$]+\(e\),e\)\}/),
    letters: outside.map(([n, code]) => "const " + n + "=" + code + ";").join("\n") + "\n" + src
  };
}

/** The page: the header of the desktop app (measured live 2026-12-30: a div beside
 *  main[data-conv-id]) around upstream's menu. */
export function menuPage(code, { css, chatId }) {
  const n = code.names;
  return `<!doctype html><meta charset=utf-8><style>.cds-menu-row[data-highlighted]{background:rgb(9,8,7)}[role=menu]{background:#eee;padding:4px}.cds-menu-row{padding:6px;width:220px}</style><style>${css}</style>
<div id=root></div><script type=module>
import {${Object.entries(n).map(([k, v]) => v + " as " + k).join(",")}} from "/a/${code.menuFile}";
${code.letters}
window.acts=[];
const h=createElement,LABEL="More options for a chat";
// Attributes as upstream's row component sets them (UV in shared-frame-DZwuy5f1.js, read from code).
const row=(id,label,key)=>h(Item,{key:id,label,className:"cds-menu-row","data-testid":id,"aria-keyshortcuts":key,"data-cds-shortcut":key,"data-cds-icon-row":"","data-counted-row":"x",onClick:()=>acts.push(id)},
  h("span",null,h("span",{"data-cds":"Icon","aria-hidden":true},"\\ue001")),h("span",null,label),key&&h("span",null,h("span",{"data-cds":"Shortcut"},h("kbd",null,key))));
const pop=(label,...rows)=>h(Portal,null,h(Positioner,{align:"start"},h(Popup,{"aria-label":label,onKeyDownCapture:${code.handler}},h("div",{"data-cds-sheet-scroll":""},...rows))));
function App(){const [k,set]=useState(0);window.rerender=()=>set(x=>x+1);
 return h("div",null,h("div",null,h("div",{"data-testid":"chat-header"},h(Root,null,h(Trigger,{"data-testid":"chat-title-menu","aria-label":LABEL},"..."),pop(LABEL,
  h(Group,null,row("pin-session-trigger",k%2?"Unpin":"Pin","p"),row("toggle-session-read-trigger","Mark as unread","u"),row("rename-session-trigger","Rename","r")),h(Separator),
  h(Group,null,h(SubRoot,null,h(SubTrigger,{label:"Move to project",className:"cds-menu-row","data-testid":"move-into-project-trigger"},h("span",null,"Move to project")),pop("Move to project",row("proj-a","Alpha"),row("proj-e","Echo"))),row("remove-from-project-trigger","Remove from project"),row("share-chat-trigger","Share")),h(Separator),
  h(Group,null,row("archive-session-trigger","Archive","a")),h(Separator),h(Group,null,row("delete-session-trigger","Delete","Backspace")))))),h("main",{"data-testid":"chat-column","data-conv-id":${JSON.stringify(chatId)}}),h("textarea",{id:"composer"}))}
createRoot(document.getElementById("root")).render(h(App));
const name=(e)=>e===document.body?"body":e.hasAttribute("data-cdb-chat-export")?"OURS":e.dataset.testid||e.id&&!/^base-ui/.test(e.id)&&e.id||e.getAttribute("role")||e.tagName;
window.look=()=>({focus:name(document.activeElement),lit:[...document.querySelectorAll("[role=menuitem]")].filter(e=>getComputedStyle(e).backgroundColor!=="rgba(0, 0, 0, 0)").map(name).join(),menus:document.querySelectorAll("[role=menu]").length,acts:acts.join(),dialog:!!document.querySelector("dialog[open]")});
window.ready=true;
</script>`;
}

const KEYS = { ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35, Enter: 13, Escape: 27, Tab: 9, " ": 32, Backspace: 8 };

/** Starts a server for the page and the assets, and a browser. page(): a fresh tab. */
export async function startRig({ chromium, assets, html, path, tmp }) {
  const server = http.createServer((q, r) => {
    const u = new URL(q.url, "http://x");
    try {
      if (u.pathname.startsWith("/a/")) { r.setHeader("content-type", "text/javascript"); return r.end(readFileSync(join(assets, basename(u.pathname)))); }
      if (u.pathname !== path) { r.statusCode = 404; return r.end(); }
      r.setHeader("content-type", "text/html; charset=utf-8");
      r.end(html);
    } catch { r.statusCode = 404; r.end(); }
  });
  await new Promise((f) => server.listen(0, "127.0.0.1", f));
  const profile = mkdtempSync(join(tmp, "rig-"));
  const child = spawn(chromium, ["--headless=new", "--no-sandbox", "--disable-gpu", "--no-first-run", "--disable-background-networking",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--user-data-dir=" + profile, "--remote-debugging-port=0", "--window-size=1000,900", "about:blank"],
    { stdio: ["ignore", "ignore", "pipe"] });
  const url = await new Promise((f, j) => {
    let seen = "";
    child.stderr.on("data", (d) => { seen += d; const m = /ws:\/\/\S+/.exec(seen); if (m) f(m[0]); });
    child.on("exit", () => j(new Error("the browser ended")));
    setTimeout(() => j(new Error("the browser offers no DevTools address")), 60000).unref();
  });
  const ws = new WebSocket(url);
  await new Promise((f, j) => { ws.onopen = f; ws.onerror = () => j(new Error("no DevTools connection")); });
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data), w = waiting.get(d.id); if (!w) return; waiting.delete(d.id); d.error ? w[1](new Error(d.error.message)) : w[0](d.result); };
  const send = (method, params = {}, sessionId) => new Promise((f, j) => { waiting.set(++n, [f, j]); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  return {
    async page(scripts = []) {
      const { targetId } = await send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      const S = (m, p) => send(m, p, sessionId);
      const js = async (expression) => {
        const r = await S("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
        return r.result.value;
      };
      const until = async (expression, ms = 15000) => {
        for (const end = Date.now() + ms; Date.now() < end; await sleep(15)) if (await js(expression)) return true;
        return false;
      };
      await S("Page.enable");
      await S("Page.bringToFront");
      await S("Page.navigate", { url: `http://127.0.0.1:${server.address().port}${path}` });
      if (!await until("!!window.ready")) throw new Error("upstream's menu did not render");
      for (const s of scripts) await js(s + ";1");
      const mouse = (type, x, y, o = {}) => S("Input.dispatchMouseEvent", { type, x, y, ...o });
      return {
        js, until, mouse, front: () => S("Page.bringToFront"),
        async key(k) {
          const text = k === "Enter" ? "\r" : k.length === 1 ? k : undefined;
          const b = { key: k, code: k === " " ? "Space" : k.length === 1 ? "Key" + k.toUpperCase() : k, windowsVirtualKeyCode: KEYS[k] ?? k.toUpperCase().charCodeAt(0) };
          await S("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", text, ...b });
          await S("Input.dispatchKeyEvent", { type: "keyUp", ...b });
          await sleep(30);
        },
        async centre(selector) { return js(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); },
        async click(x, y, clickCount = 1) {
          await mouse("mouseMoved", x, y);
          await mouse("mousePressed", x, y, { button: "left", buttons: 1, clickCount });
          await mouse("mouseReleased", x, y, { button: "left", clickCount });
          await sleep(30);
        }
      };
    },
    async close() {
      ws.close();
      const gone = new Promise((f) => child.on("exit", f));
      child.kill();
      await gone;
      server.closeAllConnections();
      server.close();
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    }
  };
}
