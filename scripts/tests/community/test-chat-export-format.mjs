#!/usr/bin/env node
/*
 * test-chat-export-format.mjs - the chat export formatter
 * (js/chat_export_format.js): tree walk, versions, artifacts, Markdown, HTML,
 * JSON, file names, timing, and the security of the HTML file. All chats in
 * fixtures/chat-export/ are invented; their shape follows the chat tree of
 * claude.ai (GET chat_conversations/<id>?tree=True), measured 2026-12-29.
 *
 * The checks run once against the real file, then against mutants of it, each
 * of which must fail the named checks. A headless Chromium (when present)
 * loads the hostile export and watches for scripts and requests.
 *
 * Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.
 */
process.env.TZ = "UTC"; // the export prints local time

import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { findChromium, readProbe } from "../lib/theme-engine-harness.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..", "..");
const MODULE_PATH = join(ROOT, "js/chat_export_format.js");
const SKIP_EXIT = 3;

if (!existsSync(MODULE_PATH)) {
  console.log("  FAIL js/chat_export_format.js is missing");
  process.exit(1);
}
const SOURCE = readFileSync(MODULE_PATH, "utf8");

function load(source) {
  const sandbox = {};
  sandbox.module = { exports: {} };
  vm.runInContext(source, vm.createContext(sandbox));
  return { ...sandbox.module.exports, source };
}

const fixture = (name) => JSON.parse(readFileSync(join(HERE, "fixtures/chat-export", name + ".json"), "utf8"));
const NOW = new Date("2026-03-05T08:00:00Z");
const ROOT_UUID = "00000000-0000-4000-8000-000000000000";
const count = (text, needle) => text.split(needle).length - 1;
const uid = (n) => "44444444-0000-4000-8000-" + String(n).padStart(12, "0");

// ---- HTML inspection ---------------------------------------------------------

const ELEMENTS = new Set(("html head meta title style body header article h1 h2 h3 h4 h5 h6 p br hr ul ol li pre code " +
  "blockquote table thead tbody tr th td em strong del a span div details summary").split(" "));
const ATTRIBUTES = new Set(["class", "href", "rel", "start", "charset", "http-equiv", "content", "name", "lang"]);
const VOID = new Set(["meta", "br", "hr"]);

// Returns a list of everything in the document that the formatter must never emit.
function inspectHtml(html) {
  const problems = [];
  const body = html.replace(/^<!doctype html>\n/, "").replace(/<style>[^<]*<\/style>/, "<style></style>");
  const open = [];
  const tag = /<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z-]+="[^"<>]*")*)>/y;
  for (let at = body.indexOf("<"); at >= 0; at = body.indexOf("<", at + 1)) {
    tag.lastIndex = at;
    const m = tag.exec(body);
    if (!m) { problems.push("unexpected markup: " + body.slice(at, at + 60)); continue; }
    const [, closing, name, attrs] = m;
    if (!ELEMENTS.has(name)) problems.push("element " + name);
    for (const a of attrs.matchAll(/\s+([a-z-]+)="([^"]*)"/g)) {
      if (!ATTRIBUTES.has(a[1])) problems.push("attribute " + a[1] + " on " + name);
      if (a[1] === "href" && !/^(https?:\/\/|mailto:)/i.test(a[2])) problems.push("href " + a[2]);
      if (a[1] === "http-equiv" && a[2] !== "Content-Security-Policy") problems.push("http-equiv " + a[2]);
    }
    if (name === "a" && !closing && !/rel="noopener noreferrer"/.test(attrs)) problems.push("link without rel");
    if (closing) { if (open.pop() !== name) problems.push("unbalanced </" + name + ">"); }
    else if (!VOID.has(name)) open.push(name);
  }
  if (open.length) problems.push("unclosed " + open.join(","));
  return problems;
}

// ---- checks ------------------------------------------------------------------

function runChecks(api, ok, { fuzz = true } = {}) {
  const run = (tree, format, extra = {}) => api.formatChatExport(tree, { format, now: NOW, ...extra });
  const linear = fixture("linear");

  // exact output, small cases
  const md = run(linear, "markdown");
  ok(md.text === [
    "# Planting a herb garden", "",
    "- Exported: 2026-03-05 08:00 (UTC+00:00)", "- Messages: 4", "- Model: claude-test-1", "",
    "## You - 2026-03-04 10:01", "", "Which herbs grow well on a **north** balcony?", "",
    "## Claude - 2026-03-04 10:02", "", "Try these:\n\n- mint\n- parsley\n\n```sh\nwater --daily\n```", "",
    "## You - 2026-03-04 10:03", "", "And basil?", "",
    "## Claude - 2026-03-04 10:04", "", "Basil wants *more* sun.", ""
  ].join("\n"), "markdown: exact output for the linear chat");
  ok(md.fileName === "Planting a herb garden 2026-03-05.md" && md.mime === "text/markdown;charset=utf-8",
    "markdown: file name and mime");
  ok(md.stats.messages === 4 && md.stats.totalMessages === 4 && md.stats.branchPoints === 0 &&
    md.stats.warnings.length === 0, "stats: linear chat");

  const html = run(linear, "html");
  ok(html.text.startsWith("<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n" +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:\">\n"),
    "html: doctype, charset and CSP first");
  ok(html.text.slice(html.text.indexOf("<article"), html.text.indexOf("</article>") + 10) ===
    "<article class=\"human\">\n<h2>You - 2026-03-04 10:01</h2>\n" +
    "<p>Which herbs grow well on a <strong>north</strong> balcony?</p>\n</article>", "html: exact first message");
  ok(html.text.includes("<div class=\"lang\">sh</div><pre><code>water --daily</code></pre>"), "html: code block with label");
  ok(html.text.includes("prefers-color-scheme:dark") && html.fileName.endsWith(".html") &&
    html.mime === "text/html;charset=utf-8", "html: dark scheme, name, mime");
  ok(inspectHtml(html.text).length === 0, "html: linear chat passes the allowlist");

  const json = run(linear, "json");
  const parsed = JSON.parse(json.text);
  const { export: meta, ...rest } = parsed;
  ok(JSON.stringify(rest) === JSON.stringify(linear), "json: linear chat is the tree as received");
  ok(meta.format_version === 1 && meta.exported_at === "2026-03-05T08:00:00.000Z" && meta.options.allVersions === false,
    "json: export object");
  ok(json.mime === "application/json" && json.fileName.endsWith(".json"), "json: name and mime");

  // versions
  const branches = fixture("branches");
  const shown = run(branches, "json");
  const shownIds = JSON.parse(shown.text).chat_messages.map((m) => m.uuid.slice(-2)).join(",");
  ok(shownIds === "03,05,06,07", "versions: default is the path to the current leaf");
  ok(shown.stats.branchPoints === 2 && shown.stats.messages === 4 && shown.stats.totalMessages === 7, "versions: stats");
  const all = run(branches, "markdown", { allVersions: true });
  const heads = all.text.split("\n").filter((l) => l.startsWith("## ")).join("\n");
  ok(heads === [
    "## 1. You - 2026-03-04 10:01 (version 1 of 2)",
    "## 2. Claude - 2026-03-04 10:02",
    "## 3. You - 2026-03-04 10:03 (version 2 of 2)",
    "## 4. Claude - 2026-03-04 10:04 (version 1 of 2)",
    "## 5. Claude - 2026-03-04 10:05 (version 2 of 2, follows message 3)",
    "## 6. You - 2026-03-04 10:06",
    "## 7. Claude - 2026-03-04 10:07"
  ].join("\n"), "versions: all branches, stable order and marks");
  const shuffled = { ...branches, chat_messages: [...branches.chat_messages].reverse() };
  ok(run(shuffled, "markdown", { allVersions: true }).text === all.text, "versions: order does not depend on array order");
  ok(!run(branches, "markdown").text.includes("version "), "versions: no marks on the version on screen");
  ok(run(branches, "html", { allVersions: true }).text.includes("Lake, first answer."), "versions: html has all branches");
  ok(JSON.parse(run(branches, "json", { allVersions: true }).text).chat_messages.length === 7, "versions: json has all");
  const extra = { ...linear, brand_new_field: { a: 1 }, chat_messages: linear.chat_messages.map((m) => ({ ...m, odd: true })) };
  const extraOut = JSON.parse(run(extra, "json").text);
  ok(extraOut.brand_new_field.a === 1 && extraOut.chat_messages.every((m) => m.odd), "json: unknown fields kept");

  // damaged trees
  const msg = (n, parent, t) => ({ uuid: uid(n), parent_message_uuid: parent ? uid(parent) : ROOT_UUID, sender: "human",
    created_at: `2026-01-01T00:0${n}:00Z`, content: [{ type: "text", text: t }] });
  const tree = (leaf, messages) => ({ name: "x", current_leaf_message_uuid: uid(leaf), chat_messages: messages });
  const attempt = (t, opts) => { try { return run(t, "markdown", opts); } catch (e) { return { text: "", stats: { warnings: ["threw " + e.message], messages: -1 } }; } };
  let r = attempt(tree(9, [msg(1, 0, "a"), msg(2, 1, "b")]));
  ok(r.stats.messages === 2 && /current message is not/.test(r.stats.warnings[0]), "damaged: missing leaf");
  r = attempt(tree(3, [msg(1, 0, "a"), msg(3, 8, "orphan")]));
  ok(r.stats.messages === 1 && r.stats.warnings.some((w) => /missing parent/.test(w)), "damaged: orphan on the path");
  r = attempt(tree(3, [msg(1, 0, "a"), msg(3, 8, "orphan")]), { allVersions: true });
  ok(r.stats.messages === 2 && r.text.includes("orphan"), "damaged: orphan kept with all versions");
  r = attempt(tree(2, [msg(1, 2, "a"), msg(2, 1, "b")]));
  ok(r.stats.messages === 2 && r.stats.warnings.some((w) => /loop/.test(w)), "damaged: cycle on the path");
  r = attempt(tree(3, [msg(3, 0, "c"), msg(1, 2, "a"), msg(2, 1, "b")]), { allVersions: true });
  ok(r.stats.messages === 3 && r.stats.warnings.some((w) => /loop/.test(w)), "damaged: cycle with all versions");
  r = attempt(tree(1, [msg(1, 0, "a"), msg(1, 0, "again"), null, {}]));
  ok(r.stats.messages === 1 && r.stats.warnings.length === 3, "damaged: duplicate, null and empty message");
  r = attempt({ name: "", chat_messages: [] });
  ok(r.stats.messages === 0 && r.text.startsWith("# Untitled chat\n"), "damaged: empty chat");
  for (const [t, f] of [[null, "html"], [{}, "html"], [linear, "pdf"], [linear, "constructor"]]) {
    let threw = false;
    try { run(t, f); } catch { threw = true; }
    ok(threw, `bad input throws (${f}, ${t ? Object.keys(t).length : t})`);
  }

  // thinking and tools
  const blocks = fixture("blocks");
  const plain = run(blocks, "markdown").text;
  ok(!plain.includes("Secret plan") && !plain.includes("wc -l") && !plain.includes("not a fence") &&
    plain.includes("There are 42 files."), "blocks: thinking and tools off by default");
  const thinking = run(blocks, "markdown", { thinking: true }).text;
  ok(thinking.includes("**Thinking**\n\n```text\nSecret plan: list the folder first.\n```") && !thinking.includes("wc -l"),
    "blocks: thinking only");
  const tools = run(blocks, "markdown", { tools: true }).text;
  ok(tools.includes("**Tool call: bash\\_tool**\n\n```json\n{\n  \"command\": \"ls | wc -l\"") && !tools.includes("Secret plan"),
    "blocks: tool call");
  ok(tools.includes("**Tool result: bash\\_tool**\n\n````\n42\n```\nnot a fence end\n````"),
    "blocks: the fence is longer than the backticks inside");
  const toolsHtml = run(blocks, "html", { tools: true, thinking: true }).text;
  ok(toolsHtml.includes("<details><summary>Thinking</summary>") && toolsHtml.includes("<summary>Tool call: bash_tool</summary>"),
    "blocks: html details");

  // artifacts
  const art = fixture("artifacts");
  const a = run(art, "markdown");
  const versions = [
    "(created)\n\n```python\nprint('hello')\nprint('bye')\n```",
    "(updated)\n\n```python\nprint('hello there $& $1')\nprint('bye')\n```",
    "(updated)\n\n```python\nprint('hello there $& $1')\nprint('see you')\n```",
    "(update not applied)\n\n> the text to replace was not found",
    "(rewritten)\n\n```python\nprint('fresh start')\n```",
    "(call failed)\n\n> the call returned an error and was not applied"
  ];
  let from = 0;
  const inOrder = versions.every((v) => { const i = a.text.indexOf(v, from); from = i + 1; return i >= 0; });
  ok(inOrder, "artifacts: replayed to the state at each point (tools off)");
  ok(!a.text.includes("stale start"), "artifacts: a failed call is not applied");
  ok(a.stats.artifacts === 6 && a.stats.warnings.length === 2, "artifacts: stats and warnings");
  const aa = run(art, "markdown", { allVersions: true });
  ok(aa.text.includes("## 9. Claude - 2026-03-04 10:09 (version 2 of 2, follows message 1)") &&
    aa.text.includes("no earlier content of this artifact") && !aa.text.includes("print('hi"),
    "artifacts: another version does not see its sibling's content");
  ok(run(art, "html").text.includes("print(&#39;fresh start&#39;)"), "artifacts: in html, escaped");
  ok(!run(art, "markdown", { tools: true }).text.includes("Tool result"), "artifacts: their tool results stay out");

  // files written by a tool. Fields of Write, SendUserFile, their results and the message's file entry:
  // measured in the desktop app 20.3155.2 on 2026-12-30 (a real chat; the text here is invented). Edit with the
  // same integration name is inferred; create_file, str_replace and "File Creation" are read in
  // upstream's page code (cae0a2e3c, c3547e30a, c7dfec03a of 20.3155.2 and 20.10192.0). A connector with
  // nothing but its name: measured in the desktop app 20.3155.2 on 2026-12-29.
  const written = fixture("files");
  const f = run(written, "markdown");
  const NOTE = "**File: /mnt/outputs/tea notes.md** ";
  const steps = [
    "I will write it.\n\n" + NOTE + "(created)\n\n```markdown\n# Tea\n\n- green\n- black\n```\n\nHere is the file.",
    NOTE + "(updated)\n\n```markdown\n# Tea\n\n- green, 80 degrees\n- black\n```",
    NOTE + "(updated)\n\n```markdown\n# Tea\n\n* green, 80 degrees\n* black\n```",
    "**File: /mnt/outputs/steep.py** (created)\n\n```python\nprint('steep')\n```",
    "**File: /mnt/outputs/steep.py** (updated)\n\n```python\nprint('pour')\n```",
    NOTE + "(rewritten)\n\n```markdown\nAll new.\n```"
  ];
  let place = 0;
  ok(steps.every((v) => { const i = f.text.indexOf(v, place); place = i + 1; return i >= 0; }),
    "files: the text of every written file is there without tool calls, at its place, as it was after each call");
  ok(f.text.includes("**File: /mnt/uploads/list.csv** (changed)\n\n> the earlier content of this file is not in the exported messages, so its text is not shown; \"Include tool calls\" shows the change"),
    "files: a change whose text is unknown says so and names the option");
  ok(f.text.includes("**File: /etc/tea.conf** (call failed)\n\n> the call returned an error") && !f.text.includes("steep=forbidden") &&
    f.text.includes("**File: /mnt/outputs/later.txt** (call failed)\n\n> the call was cancelled") && !f.text.includes("never written"),
    "files: a failed and a cancelled call are not shown as written");
  ok(!f.text.includes("board-7") && !f.text.includes("connector text") && !f.text.includes("Tool "), "files: a connector's tool of the same name is an ordinary tool call");
  ok(f.stats.files === 9 && f.stats.artifacts === 0 && f.stats.warnings.length === 4, "files: stats and warnings");
  const GAP = "file \"Shared/tea list\": the tool create_file (Google Drive) may not be Claude's own, so its text is not shown; \"Include tool calls\" shows the call";
  ok(!f.text.includes("drive text") && f.text.includes("*[" + GAP.replace("create_file", "create\\_file") + "]*") && f.stats.warnings.includes(GAP),
    "files: a tool that may be a connector's is not shown as Claude's file, and the gap is named in the file and in the notes");
  const ft = run(written, "markdown", { tools: true }).text;
  ok(ft.includes("drive text") && !ft.includes("may not be Claude's own"), "files: with tool calls that call is there and the note is not");
  ok(count(ft, "- green, 80 degrees\n- black") === 1 && !ft.includes("File created successfully") && count(ft, "Tool call: create\\_file") === 1 && ft.includes("**Tool call: SendUserFile**"),
    "files: with tool calls a shown file is not repeated as a call");
  ok(ft.includes("\"new_string\": \"teapot\"") && ft.includes("steep=forbidden") && ft.includes("Permission denied") && ft.includes("connector text") && !ft.includes("shows the change"),
    "files: with tool calls the ones without a text are there in full");
  const fh = run(written, "html").text;
  ok(fh.includes("<div class=\"artifact\"><p><strong>File: /mnt/outputs/tea notes.md</strong> (created)</p>") && fh.includes("<pre><code># Tea\n\n- green\n- black") && inspectHtml(fh).length === 0, "files: in html");
  ok(JSON.parse(run(written, "json").text).chat_messages[1].content[1].input.content === "# Tea\n\n- green\n- black\n", "files: json holds them as received");
  let callId = 0;
  // [tool, input, fields of its result or null for none, more fields of the call]
  const calls = (...list) => ({ name: "x", current_leaf_message_uuid: uid(1), chat_messages: [{ uuid: uid(1), parent_message_uuid: ROOT_UUID, sender: "assistant", content: list.flatMap(([name, input, result = {}, more = {}]) => {
    const id = "t" + ++callId;
    return [{ type: "tool_use", id, name, input, ...more }, ...(result ? [{ type: "tool_result", tool_use_id: id, name, content: [], ...result }] : [])];
  }) }] });
  const P = "/a.txt";
  const lost = run(calls(["Write", { file_path: P, content: "one two" }], ["Edit", { file_path: P, old_string: "three", new_string: "four" }], ["Edit", { file_path: P, old_string: "one", new_string: "1" }]), "markdown").text;
  ok(count(lost, "(changed)") === 2 && count(lost, "```text") === 1 && !lost.includes("1 two"), "files: after a change that does not fit, the text counts as unknown");
  ok(run(calls(["Write", {}], ["Write", { file_path: P }]), "markdown").text.includes("(changed)\n\n> the call does not hold the text") && run(calls(["Write", {}]), "markdown").stats.files === 0, "files: a call cut off before its path or its text");
  const everywhere = run(calls(["Write", { file_path: P, content: "x".repeat(200000) }], ["Edit", { file_path: P, old_string: "x", new_string: "y".repeat(1000), replace_all: true }]), "markdown");
  ok(everywhere.stats.warnings.some((w) => /replay limit/.test(w)) && everywhere.text.length < 1e6, "files: replacing everywhere counts as replay work");
  const sib = calls(["Write", { file_path: P, content: "one" }]);
  sib.chat_messages.push({ uuid: uid(2), parent_message_uuid: uid(1), sender: "assistant", content: calls(["Edit", { file_path: P, old_string: "one", new_string: "two" }]).chat_messages[0].content });
  sib.current_leaf_message_uuid = uid(2);
  ok(run(sib, "markdown").text.includes("```text\ntwo"), "files: a later message builds on an earlier one");
  sib.chat_messages[1].index = 2;
  sib.chat_messages.splice(1, 0, { uuid: uid(3), parent_message_uuid: uid(1), sender: "assistant", content: calls(["Write", { file_path: P, content: "three" }]).chat_messages[0].content });
  ok(run(sib, "markdown", { allVersions: true }).text.includes("```text\ntwo"), "files: a sibling version does not change what another one builds on");
  ok(run(calls(["Write", { file_path: P, content: "a b a" }], ["Edit", { file_path: P, old_string: "a", new_string: "c" }]), "markdown").text.includes("```text\nc b a\n```"), "files: a plain edit replaces the first match only");
  ok(run(calls(["Write", { file_path: P, content: "aaaa aa" }], ["Edit", { file_path: P, old_string: "aa", new_string: "$&a", replace_all: true }]), "markdown").text.includes("```text\n$&a$&a $&a\n```"), "files: replacing everywhere goes left to right, does not overlap and takes the text as it is");
  const cut = run(calls(["Write", { file_path: P, content: "keep all" }], ["Edit", { file_path: P, old_string: "all" }], ["Edit", { file_path: P, new_string: "x" }]), "markdown").text;
  ok(count(cut, "(changed)\n\n> the call does not hold the whole change") === 2 && count(cut, "```text") === 1, "files: a missing text of an edit is no deletion");

  // did the call run at all? A Write without a result: not seen live
  const never = run(calls(["Write", { file_path: P, content: "NEVER RAN" }, null], ["Edit", { file_path: P, old_string: "NEVER", new_string: "x" }]), "markdown");
  ok(never.text.includes("**File: /a.txt** (not confirmed)\n\n> the chat data has no result for this call, so its text is not shown; \"Include tool calls\" shows the call") && !never.text.includes("NEVER RAN") && !never.text.includes("x RAN") && never.stats.warnings.length === 2,
    "files: a call without a result is not confirmed, its text not shown and not built on");
  ok(run(calls(["Write", { file_path: P, content: "NEVER RAN" }, null]), "markdown", { tools: true }).text.includes("\"content\": \"NEVER RAN\""), "files: with tool calls it is still there as a call");
  const noId = calls(["Write", { file_path: P, content: "NEVER RAN" }]);
  noId.chat_messages[0].content.forEach((b) => { delete b.id; delete b.tool_use_id; });
  ok(run(noId, "markdown").text.includes("(not confirmed)"), "files: a call without an id has no result either");
  const apart = (result) => {
    const c = calls(["Write", { file_path: P, content: "ELSEWHERE" }, result]);
    const moved = c.chat_messages[0].content.pop();
    c.chat_messages.push({ uuid: uid(2), parent_message_uuid: uid(1), sender: "assistant", content: [moved] });
    c.current_leaf_message_uuid = uid(2);
    return run(c, "markdown").text;
  };
  ok(apart({}).includes("(created)\n\n```text\nELSEWHERE") && apart({ is_error: true }).includes("(call failed)") && !apart({ is_error: true }).includes("ELSEWHERE"), "files: the result counts wherever it is on the exported path");
  const twice = calls(["Write", { file_path: P, content: "TWICE" }]);
  twice.chat_messages[0].content.push({ ...twice.chat_messages[0].content[1], is_error: true });
  const twiceBack = JSON.parse(JSON.stringify(twice)); twiceBack.chat_messages[0].content.push(twiceBack.chat_messages[0].content.splice(1, 1)[0]);
  ok([twice, twiceBack].every((q) => run(q, "markdown").text.includes("(call failed)")), "files: two results for one call: the failure counts");

  // whose tool is it? Upstream's order (20.3155.2 and 20.10192.0): marks of a connector, origin, integration
  // name. Call and result carry the same fields (measured 2026-12-30).
  const INPUTS = { create_file: { path: P, file_text: "TEXT" }, Write: { file_path: P, content: "TEXT" }, Edit: { file_path: P, old_string: "TE", new_string: "te" }, str_replace: { path: P, old_str: "TE", new_str: "te" } };
  const answer = (more, tool = "create_file", back = more) => run(calls([tool, INPUTS[tool], back, more]), "markdown").text;
  const whose = (...a) => answer(...a).includes("**File: ");
  const NAMES = ["Claude Code", "File Creation"];
  ok(whose({ integration_name: "Claude Code" }, "Write"), "files: Write named \"Claude Code\", as measured live, is Claude's own");
  ok(Object.keys(INPUTS).every((tool) => NAMES.every((name, i) => whose({ integration_name: name }, tool) === (i === (/^[A-Z]/.test(tool) ? 0 : 1)))), "files: each of the two names counts for its own tools only");
  ok(["claude code", "Claude Code ", "Claude Code 2", "Claude", "constructor", "Google Drive"].every((name) => ["Write", "create_file"].every((tool) => !whose({ integration_name: name }, tool))), "files: a name that is only like it is not Claude's");
  ok([{ mcp_server_url: "u" }, { mcp_server_uuid: "u" }, { is_mcp_app: true }, { tool_origin: "third_party" }].every((m) => !whose({ integration_name: "Claude Code", ...m }, "Write")), "files: Claude's name does not help a connector that shows a mark");
  ok([{ integration_name: "Google Drive" }, { integration_name: "Claude Code", mcp_server_url: "u" }].every((back) => !whose({ integration_name: "Claude Code" }, "Write", back) && answer({ integration_name: "Claude Code" }, "Write", back).includes("may not be Claude's own")), "files: a result of another tool does not confirm it");
  ok(whose({ integration_name: "Claude Code" }, "Write", {}) && run(calls(["Write", INPUTS.Write, null, { integration_name: "Claude Code" }]), "markdown").text.includes("(not confirmed)"), "files: with Claude's name a result is still needed");
  ok([{ integration_name: "Brand New" }, { integration_name: { a: 1 } }, { tool_origin: 7 }].every((m) => answer(m, "Write").includes("the tool Write") && answer(m, "Write").includes("may not be Claude's own")), "files: a new name or an unknown shape: the text is left out and the gap is named");
  ok([{ mcp_server_url: "https://x.example" }, { tool_origin: "third_party" }].every((m) => !answer(m, "Write").includes("may not be")), "files: a call that is certainly a connector's gets no note, as every other tool call");
  ok(!run(calls(["Search", { file_path: P }, {}, { integration_name: "Google Drive" }]), "markdown").text.includes("may not be"), "files: nor does a tool that writes no file");
  const evilGap = run(calls(["Write", { file_path: "</p><script>window.__pwned=31</script>", content: "x" }, {}, { integration_name: "<img src=x onerror=window.__pwned=32>" }]), "html").text;
  ok(inspectHtml(evilGap).length === 0 && evilGap.includes("&lt;script&gt;window.__pwned=31") && evilGap.includes("&lt;img src=x onerror=window.__pwned=32"), "files: path and tool name in that note are escaped");
  ok([{}, { tool_origin: "first_party" }, { tool_origin: "first_party", integration_name: "Any Name" }, { tool_origin: null, integration_name: "" }].every((m) => whose(m)), "files: Claude's own tool: no mark, or a first-party origin whatever the integration name");
  for (const more of [{ integration_name: "Google Drive" }, { mcp_server_url: "https://x.example" }, { mcp_server_uuid: "u" }, { is_mcp_app: true }, { is_mcp_app: true, tool_origin: "first_party" }, { mcp_server_uuid: "u", tool_origin: "first_party" }, { mcp_server_url: "u", tool_origin: "first_party" }, { tool_origin: "third_party" }]) {
    ok(!whose(more), "files: a connector's tool is no file of Claude's: " + JSON.stringify(more));
  }
  ok([{ tool_origin: "brand_new" }, { tool_origin: 7 }, { tool_origin: {} }, { tool_origin: false }, { integration_name: { a: 1 } }, { mcp_server_url: 1 }].every((m) => !whose(m)), "files: an unknown shape is an ordinary tool call");

  // work, in counted steps and not in time: what the engine would be asked to compare
  const stepsOf = (tree) => {
    let n = 0;
    const context = vm.createContext({ module: { exports: {} }, count: (k) => { n += k; } });
    vm.runInContext(`(function () { var P = String.prototype, code = P.charCodeAt, find = P.indexOf;
      P.charCodeAt = function (i) { count(1); return code.call(this, i); };
      P.indexOf = function (s, from) { count(String(s).length > 32 ? this.length * String(s).length : this.length); return find.call(this, s, from); }; })();`, context);
    vm.runInContext(api.source, context);
    context.tree = JSON.stringify(tree);
    const out = vm.runInContext(`module.exports.formatChatExport(JSON.parse(tree), { format: "markdown", now: new Date(0) })`, context);
    return { n, out };
  };
  const slow = "a".repeat(2000) + "b" + "a".repeat(2000);
  for (const [tool, tree] of [
    ["edit", calls(["Write", { file_path: P, content: "a".repeat(50000) }], ["Edit", { file_path: P, old_string: slow, new_string: "" }])],
    ["artifact update", calls(["artifacts", { command: "create", id: "s", content: "a".repeat(50000) }], ["artifacts", { command: "update", id: "s", old_str: slow, new_str: "" }])]
  ]) {
    const { n, out } = stepsOf(tree);
    ok(n < 1e6 && /not hold|not found/.test(out.stats.warnings[0]), `work: a long search text that almost fits costs steps in line with its length (${tool}: ${n < 1e6 ? "ok" : n})`);
  }
  const doubling = stepsOf(calls(["Write", { file_path: P, content: "x".repeat(100000) }], ...Array.from({ length: 9 }, () => ["Edit", { file_path: P, old_string: "x", new_string: "xx", replace_all: true }])));
  ok(doubling.out.stats.warnings.some((w) => /replay limit/.test(w)) && count(doubling.out.text, "(updated)") === 5 && doubling.out.text.includes("(changed)\n\n> the artifact replay limit was reached"), "work: each replacement counts, past the limit the file is called changed");

  const big = "y".repeat(1e6);
  const newest = run(calls(...Array.from({ length: 12 }, (_, i) => [["Write", { file_path: P, content: "version " + i + ";" + big }], ["Edit", { file_path: P, old_string: "not there", new_string: "" }]]).flat()), "markdown").text;
  ok(newest.includes("version 11;") && !newest.includes("version 6;") && newest.length < 6e6, "files: past the size limit the newest version is the one that stays, whatever came between");

  // Two branches of one chat, past the size limit (the filler file takes the first 5 MB).
  // tails: the calls of the messages that follow the shared one.
  const fork = (...tails) => {
    const c = calls(...Array.from({ length: 6 }, () => ["Write", { file_path: "/filler", content: big }]), ["Write", { file_path: P, content: "SHARED line;" + big }]);
    tails.forEach((t, i) => c.chat_messages.push({ uuid: uid(i + 2), parent_message_uuid: uid(1), sender: "assistant", index: i, content: t ? calls(t).chat_messages[0].content : [{ type: "text", text: "no change" }] }));
    c.current_leaf_message_uuid = uid(tails.length + 1);
    return run(c, "markdown", { allVersions: true }).text;
  };
  const change = (to) => ["Edit", { file_path: P, old_string: "SHARED", new_string: to }];
  const both = fork(change("LEFT"), change("RIGHT"));
  ok(both.includes("LEFT line;") && both.includes("RIGHT line;") && !both.includes("SHARED line;"), "branches: a file changed differently in two branches: past the size limit both newest texts stay, the replaced one goes");
  ok([fork(change("LEFT"), null), fork(null, change("LEFT"))].every((x) => x.includes("LEFT line;") && x.includes("SHARED line;")), "branches: a text that only one branch replaces is still the newest of the other and stays");

  const mixed = run(calls(["artifacts", { command: "create", id: P, content: "art" }], ["Edit", { file_path: P, old_string: "art", new_string: "file" }]), "markdown").text;
  ok(!mixed.includes("```text\nfile") && mixed.includes("(changed)"), "files: a file and an artifact of the same name are two things");
  const evil = "</code></pre><script>window.__pwned=30</script>";
  const evilHtml = run(calls(["Write", { file_path: "/x/" + evil + ".md", content: evil }]), "html").text;
  ok(inspectHtml(evilHtml).length === 0 && count(evilHtml, "&lt;script&gt;window.__pwned=30") >= 2, "files: path and text are escaped in html");
  ok(run(calls(["Write", { file_path: "/x`y\n# z.md", content: "```\n# not a heading" }]), "markdown").text.includes("**File: /x\\`y \\# z.md** (created)\n\n````markdown\n```\n# not a heading\n````"), "files: path and text cannot break out in markdown");

  // Retry in a hub chat: the own message has two versions as well (live 2026-12-30: 10 messages,
  // 8 on the path, 1 branch point)
  const retry = fixture("retry");
  const r8 = run(retry, "markdown"), r10 = run(retry, "markdown", { allVersions: true });
  ok(r8.stats.messages === 8 && r10.stats.messages === 10 && [r8, r10].every((q) => q.stats.totalMessages === 10 && q.stats.branchPoints === 1 && !q.stats.warnings.length), "retry: 8 of 10 and 10 of 10, one branch point");
  ok(!r8.text.includes("First answer") && r8.text.includes("Second answer") && r10.text.split("\n").filter((l) => l.startsWith("## ")).slice(2, 7).join("\n") === [
    "## 3. You - 2026-03-04 10:03 (version 1 of 2)", "## 4. Claude - 2026-03-04 10:04",
    "## 5. You - 2026-03-04 10:05 (version 2 of 2, follows message 2)", "## 6. Claude - 2026-03-04 10:06",
    "## 7. You - 2026-03-04 10:07"].join("\n"), "retry: each own message is followed by its own reply, both marked");

  ok(run(calls(["artifacts", { command: "create", id: "l", language: "js\n```\n# out", content: "c" }], ["artifacts", { command: "create", id: "l2", language: "c++", content: "c" }]), "markdown").text.split("```").length === 5 &&
    run(calls(["artifacts", { command: "create", id: "l2", language: "c++", content: "c" }]), "markdown").text.includes("```c++\nc"), "artifacts: a language that is no plain word is left out of the fence line");

  // attachments, files, citations, stopped
  const att = run(fixture("attachments"), "markdown");
  ok(att.text.includes("Files:\n- photo.png (image, 1.5 MB)\n- report.pdf (document, 512 B)"), "attachments: files by name and size");
  ok(att.text.includes("Attachment: notes.txt (2.0 KB)\n\n````\nline one\n```\nline two\n````"), "attachments: extracted content fenced");
  ok(att.text.includes("Attachment: Pasted text (12 B)\n\n```\npasted words\n```"), "attachments: pasted text without a name");
  ok(att.text.includes("*[Image: photo.png]*"), "attachments: image block named after its file");
  ok(att.fileName === "Notes- March-April 2026-03-05.md", "file name: separators replaced");
  const cited = run(fixture("citations"), "markdown").text;
  ok(cited.includes("Sources:\n\n1. [First \\[source\\]](https://example.org/a_%28b%29)\n2. [Second](https://example.org/two)\n"),
    "citations: numbered, deduplicated");
  ok(run(fixture("citations"), "html").text.includes(
    "<li><a href=\"https://example.org/two\" rel=\"noopener noreferrer\">Second</a></li></ol>"), "citations: html list");
  const stopped = run(fixture("stopped"), "markdown").text;
  ok(stopped.includes("## Claude - 2026-03-04 10:02 (stopped)"), "stopped reply is marked");
  ok(stopped.endsWith("```text\n1\n2\n3\n```\n"), "stopped reply: the open fence is closed");

  // Markdown renderer
  const h = (s) => api.markdownToHtml(s);
  const same = (input, output, label) => ok(h(input) === output, "renderer: " + label);
  same("# T\n\n## U ##", "<h3>T</h3>\n<h4>U</h4>", "headings");
  same("a\nb  \nc\\\nd\n\ne", "<p>a<br>\nb<br>\nc<br>\nd</p>\n<p>e</p>", "paragraphs and line breaks");
  same("*a* **b** ***c*** _d_ __e__ ~~f~~ snake_case_name 2 * 3 * 4",
    "<p><em>a</em> <strong>b</strong> <em><strong>c</strong></em> <em>d</em> <strong>e</strong> <del>f</del> snake_case_name 2 * 3 * 4</p>",
    "emphasis");
  same("**a *b** c*", "<p><em><em>a <em>b</em></em> c</em></p>", "crossed emphasis stays nested (as CommonMark)");
  same("`a<b` `` x`y `` \\*no\\* `open", "<p><code>a&lt;b</code> <code>x`y</code> *no* `open</p>", "inline code and escapes");
  same("~~~py\n```\n~~~", "<div class=\"lang\">py</div><pre><code>```</code></pre>", "tilde fence");
  same("    x = 1\n      y", "<pre><code>x = 1\n  y</code></pre>", "indented code");
  same("> a\n> > b", "<blockquote>\n<p>a</p>\n<blockquote>\n<p>b</p>\n</blockquote>\n</blockquote>", "nested quotes");
  same("- a\n  - b\n    1. c\n- d",
    "<ul>\n<li>\na\n<ul>\n<li>\nb\n<ol>\n<li>\nc\n</li>\n</ol>\n</li>\n</ul>\n</li>\n<li>\nd\n</li>\n</ul>", "nested lists");
  same("3. a\n\n4. b", "<ol start=\"3\">\n<li>\n<p>a</p>\n</li>\n<li>\n<p>b</p>\n</li>\n</ol>", "loose ordered list");
  same("1. a\n\n   ```\n   x\n\n   y\n   ```\n2. b",
    "<ol>\n<li>\n<p>a</p>\n<pre><code>x\n\ny</code></pre>\n</li>\n<li>\n<p>b</p>\n</li>\n</ol>", "fence inside a list item");
  same("| a | b | c |\n|:--|:-:|--:|\n| 1 | x\\|y |",
    "<table><thead><tr><th>a</th><th class=\"c\">b</th><th class=\"r\">c</th></tr></thead><tbody>\n" +
    "<tr><td>1</td><td class=\"c\">x|y</td><td class=\"r\"></td></tr>\n</tbody></table>", "GFM table");
  same("a\n\n---\n\n* * *", "<p>a</p>\n<hr>\n<hr>", "rules");
  same("[x](https://e.org/a_(b) \"t\") <mailto:a@b.c> [**y**](HTTP://e.org)",
    "<p><a href=\"https://e.org/a_(b)\" rel=\"noopener noreferrer\">x</a> " +
    "<a href=\"mailto:a@b.c\" rel=\"noopener noreferrer\">mailto:a@b.c</a> " +
    "<a href=\"HTTP://e.org\" rel=\"noopener noreferrer\"><strong>y</strong></a></p>", "links");
  same("![alt](https://e.org/i.png)",
    "<p><span class=\"image\">[image: alt]</span> <a href=\"https://e.org/i.png\" rel=\"noopener noreferrer\">https://e.org/i.png</a></p>",
    "image as alt text and URL");
  same("$x^2$ <b>raw</b>", "<p>$x^2$ &lt;b&gt;raw&lt;/b&gt;</p>", "math and raw HTML stay text");

  // random input must never produce markup of its own or unbalanced tags
  const pieces = ["*", "**", "_", "`", "```", "[", "]", "(", ")", "](", "https://e.org/", "javascript:", "!", "<", ">", "\"",
    "'", "&", " ", " ", "a", "b", "\n", "\n\n", "- ", "1. ", "> ", "# ", "|", "---", "~~", "\\", "    ", "<script>", "="];
  let seed = 351, broken = "";
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < (fuzz ? 4000 : 0) && !broken; i++) {
    let s = "";
    for (let k = random(60); k >= 0; k--) s += pieces[random(pieces.length)];
    const problems = inspectHtml(h(s));
    if (problems.length) broken = JSON.stringify(s) + " -> " + problems[0];
  }
  ok(!broken, "renderer: 4000 random inputs stay inside the allowlist" + (broken ? " " + broken : ""));

  // security
  const hostile = fixture("hostile");
  const out = run(hostile, "html", { thinking: true, tools: true });
  const x = out.text;
  const problems = inspectHtml(x);
  ok(problems.length === 0, "security: allowlist of elements and attributes" + (problems.length ? " - " + problems.slice(0, 3).join("; ") : ""));
  ok(!/<script/i.test(x), "security: no <script");
  const tags = x.match(/<[^>]*>/g) || [];
  ok(!tags.some((t) => /\son\w+=/i.test(t.replace(/="[^"]*"/g, "="))), "security: no on...= attribute");
  ok(!tags.some((t) => /\s(href|src)="\s*(javascript|data|vbscript):/i.test(t)), "security: no javascript: or data: in href or src");
  ok(!tags.some((t) => /\ssrc=/i.test(t)), "security: nothing has a src");
  ok((x.match(/<style>/g) || []).length === 1 && (x.match(/<\/style>/g) || []).length === 1 &&
    (x.match(/<title>/g) || []).length === 1, "security: one style and one title");
  const title = "../../&lt;script&gt;alert(&#39;t&#39;)&lt;/script&gt;&quot;&#39;&amp; &lt;/title&gt;";
  ok(x.includes("<title>" + title + "</title>") && x.includes("<h1>" + title + "</h1>"), "security: title escaped");
  const escaped = {
    "message script": "&lt;script&gt;window.__pwned=1&lt;/script&gt;",
    "img onerror": "&lt;img src=x onerror=&quot;window.__pwned=1&quot;&gt;",
    "closing style": "&lt;/style&gt;&lt;/title&gt;&lt;/pre&gt;",
    "javascript link": "[click](javascript:window.__pwned=3)",
    "data link": "[data](data:text/html,&lt;script&gt;1",
    "relative link": "[rel](//evil.example/x)",
    "quote break": "&quot;onmouseover=&quot;window.__pwned=4",
    "fence language": "<div class=\"lang\">&quot;&gt;&lt;script&gt;",
    "table cell": "<td>&lt;script&gt;1&lt;/script&gt;</td>",
    "attachment name": "../../.ssh/&quot;&gt;&lt;img src=x onerror=1&gt;.txt",
    "attachment text": "window.__pwned=8&lt;/script&gt;",
    "file name": "&lt;/li&gt;&lt;script&gt;window.__pwned=9",
    "thinking": "window.__pwned=10&lt;/script&gt;",
    "tool name": "&lt;/summary&gt;&lt;script&gt;window.__pwned=11",
    "tool input": "window.__pwned=12&lt;/script&gt;",
    "tool result": "&lt;script&gt;window.__pwned=13&lt;/script&gt;",
    "artifact title": "&lt;/strong&gt;&lt;script&gt;window.__pwned=14",
    "artifact content": "&lt;script&gt;window.__pwned=15",
    "block type": "&lt;script&gt;window.__pwned=16",
    "citation": "&lt;script&gt;cite&lt;/script&gt; - javascript:window.__pwned=17",
    "model": "&lt;/p&gt;&lt;script&gt;window.__pwned=18"
  };
  for (const [name, needle] of Object.entries(escaped)) ok(x.includes(needle), "security: escaped " + name);
  ok(!/[\u0000-\u0008\u000b-\u001f]/.test(x), "security: no control characters in the html");
  const hmd = run(hostile, "markdown", { thinking: true, tools: true });
  ok(hmd.text.startsWith("# ../../\\<script\\>alert('t')\\</script\\>\"'\\& \\</title\\>\n"), "security: markdown title is one escaped line");
  ok(hmd.text.includes("`````\n```\n````\n~~~\n</pre>"), "security: markdown fence outgrows the attachment's");
  ok(!/\]\(javascript:window\.__pwned=17/.test(hmd.text), "security: markdown source list has no javascript link");

  // file names
  const name = (n) => run({ ...linear, name: n }, "json").fileName;
  ok(out.fileName === "script-alert('t')-script-'& -title 2026-03-05.html", "file name: hostile title");
  ok(name("../..\\..//etc") === "etc 2026-03-05.json", "file name: no path, no leading dot");
  ok(name(" .hidden.") === "hidden 2026-03-05.json", "file name: leading and trailing dots");
  ok(name("a\u0000b\nc\u202ed") === "a b cd 2026-03-05.json", "file name: control and bidi characters");
  ok(name("...") === "chat 2026-03-05.json" && name("") === "chat 2026-03-05.json" && name(undefined) === "chat 2026-03-05.json",
    "file name: fallback");
  const long = name("\u00e4\u{1F33F}".repeat(200));
  ok(Buffer.byteLength(long) <= 160 && !/\uFFFD/.test(Buffer.from(long).toString()), "file name: capped in bytes, pairs whole");

  // ---- every chat-derived field, at each place that wraps it
  const bad = (tag) => `<${tag}>*x*`;
  const inMd = (tag) => `\\<${tag}\\>\\*x\\*`;
  const inHtml = (tag) => `&lt;${tag}&gt;*x*`;
  const use = (name, input, id) => ({ type: "tool_use", id, name, input });
  const fields = {
    name: bad("chatname"), model: bad("model"), current_leaf_message_uuid: uid(2), chat_messages: [
      { uuid: uid(1), parent_message_uuid: ROOT_UUID, sender: "human", content: [],
        attachments: [{ file_name: bad("attachment"), extracted_content: "" }], files: [{ file_name: bad("file"), file_uuid: "f1" }] },
      { uuid: uid(2), parent_message_uuid: uid(1), sender: "assistant", content: [
        use(bad("call"), {}, "1"), { type: "tool_result", tool_use_id: "1", name: bad("result"), content: "r" },
        { type: bad("block") },
        use("artifacts", { command: "create", id: "a", title: bad("art"), content: "c" }, "2"),
        use("artifacts", { command: bad("command"), id: "a" }, "3"),
        { type: "text", text: "t", citations: [
          { url: "https://e.org/safe", title: bad("source") }, { url: "https://e.org/a b*c*", title: bad("unsafe") },
          { title: bad("nourl") }] }
      ] }
    ]
  };
  const fmd = run(fields, "markdown", { tools: true }).text;
  const fhtml = run(fields, "html", { tools: true }).text;
  for (const tag of ["chatname", "model", "attachment", "file", "call", "result", "block", "art", "command", "source", "unsafe", "nourl"]) {
    ok(fmd.includes(inMd(tag)) && !fmd.includes(`<${tag}>`), "escaping: markdown " + tag);
    ok(fhtml.includes(inHtml(tag)) && !fhtml.includes(`<${tag}>`), "escaping: html " + tag);
  }
  ok(fmd.includes("https://e.org/a b\\*c\\*"), "escaping: markdown unsafe citation URL");
  ok(fhtml.includes(" - https://e.org/a b*c*</li>") && !fhtml.includes("href=\"https://e.org/a b"),
    "links: a URL with a blank is not a link (html)");
  ok(!fmd.includes("](https://e.org/a b"), "links: a URL with a blank is not a link (markdown)");

  // ---- href and visible URL are escaped too
  const q = "https://e.org/?a=1&b='2'", eq = "https://e.org/?a=1&amp;b=&#39;2&#39;";
  const a1 = (label) => `<a href="${eq}" rel="noopener noreferrer">${label}</a>`;
  ok(h(`[x](${q})`) === `<p>${a1("x")}</p>`, "escaping: link href");
  ok(h(`[](${q})`) === `<p>${a1(eq)}</p>`, "escaping: link without a label");
  ok(h(`![](${q})`) === `<p><span class="image">[image]</span> ${a1(eq)}</p>`, "escaping: image URL");
  ok(h("![](data:<b>)") === "<p><span class=\"image\">[image]</span> data:&lt;b&gt;</p>", "escaping: unsafe image URL");
  ok(h("![<b>](data:x)").includes("[image: &lt;b&gt;]"), "escaping: image alt text");
  ok(h("<https://e.org/?a=1&b>") === "<p><a href=\"https://e.org/?a=1&amp;b\" rel=\"noopener noreferrer\">https://e.org/?a=1&amp;b</a></p>",
    "escaping: autolink");

  // ---- bare URLs
  const link = (u, shown = u) => `<a href="${u}" rel="noopener noreferrer">${shown}</a>`;
  const E = "https://e.org/x";
  same(`see ${E}. Or ${E}, ${E}? ${E}!`, `<p>see ${link(E)}. Or ${link(E)}, ${link(E)}? ${link(E)}!</p>`, "bare URL, punctuation");
  same(`(${E}) ${E}_(a) [${E}]`, `<p>(${link(E)}) ${link(E + "_(a)")} [${link(E)}]</p>`, "bare URL, brackets");
  same(`**${E}** _${E}_ "${E}" <b ${E}>`,
    `<p><strong>${link(E)}</strong> <em>${link(E)}</em> &quot;${link(E)}&quot; &lt;b ${link(E)}&gt;</p>`, "bare URL, wrapped");
  same("http://e.org/?a&b", `<p>${link("http://e.org/?a&amp;b")}</p>`, "bare URL, escaped");
  same(`\`${E}\` [a ${E}](${E}) xhttps://e.org https:// https://)`,
    `<p><code>${E}</code> ${link(E, "a " + E)} xhttps://e.org https:// https://)</p>`, "bare URL, not linked");
  ok(!h("https://e.org/" + "a".repeat(2100)).includes("<a "), "renderer: over-long bare URL is not a link");
  same("[[a](https://e.org \"t\")](javascript:x)", `<p>[${link("https://e.org", "a")}](javascript:x)</p>`,
    "link inside brackets that do not link");

  // ---- the end of a stopped reply
  const two = (text) => ({ name: "t", current_leaf_message_uuid: uid(2), chat_messages: [
    { uuid: uid(1), parent_message_uuid: ROOT_UUID, sender: "assistant", content: [{ type: "text", text }] },
    { uuid: uid(2), parent_message_uuid: uid(1), sender: "human", content: [{ type: "text", text: "NEXT" }] }] });
  // [what, message, what may be added to it]
  const fences = [
    ["stopped inside a list (A)", "1. Run:\n   ```sh\n   npm i", ""],
    ["complete fence on a marker line (B)", "- ```js\n  code\n  ```", ""],
    ["marker-line fence, then a stopped one", "- ```js\n  code\n  ```\n\n```\nx", "\n```"],
    ["marker-line fence left open, then a complete one", "- ```js\n  code\n\n```\nx\n```", ""],
    ["quote, then a stopped one", "> ```\n> a\n\n```\nx", "\n```"],
    ["stopped inside a quote", "> ```js\n> code", ""],
    ["stopped at the top", "```js\ncode", "\n```"],
    ["shorter fence inside", "````\n```\nx", "\n````"],
    ["indented tilde fence", "  ~~~\nx", "\n~~~"],
    ["complete fence in a list", "1. Run:\n   ```sh\n   npm i\n   ```", ""],
    ["fence inside a comment", "<!--\n```\n-->", ""],
    ["lazy line keeps the list open", "- a\nlazy\n  ```\nx", ""],
    ["fence in a nested list", "- a\n  - b\n\n    ```\n    c", ""]
  ];
  for (const [what, text, added] of fences) {
    const out = run(two(text), "markdown").text;
    const start = out.indexOf("\n\n", out.indexOf("## Claude")) + 2;
    ok(out.slice(start, out.indexOf("\n\n## You")) === text + added, "fence: " + what);
    ok(headingSurvives(out), "fence: the next heading stays a heading - " + what);
  }

  // ---- order, ids, names, keys, time zone
  const at = (n, index, created_at, text) => ({ uuid: uid(n), parent_message_uuid: ROOT_UUID, sender: "human", index, created_at,
    content: [{ type: "text", text }] });
  const orderOf = (messages) => JSON.parse(run({ chat_messages: messages }, "json", { allVersions: true }).text) &&
    run({ chat_messages: messages }, "markdown", { allVersions: true }).text.match(/word\d/g).join();
  ok(orderOf([at(1, 0, "2026-01-01T00:00:05.500000Z", "word2"), at(2, 0, "2026-01-01T00:00:05Z", "word1")]) === "word1,word2",
    "versions: times are compared as times");
  ok(orderOf([at(1, 7, "2026-01-01T00:00:05Z", "word2"), at(2, 3, "2026-01-01T00:00:05Z", "word1")]) === "word1,word2",
    "versions: index breaks a tie of times");
  const noIds = run({ current_leaf_message_uuid: uid(1), chat_messages: [{ uuid: uid(1), sender: "assistant", content: [
    use("artifacts", { command: "create", id: "a", content: "kept" }), { type: "tool_result", is_error: true, content: "other" }] }] },
  "markdown", { tools: true });
  ok(noIds.text.includes("(created)") && noIds.text.includes("Tool result") && noIds.stats.warnings.length === 0,
    "artifacts: missing ids do not match each other");
  ok(name("a\u061cb\u200ec") === "abc 2026-03-05.json", "file name: all direction marks removed");
  const taken = { ...linear, export: "theirs", export_2: "also theirs", export_original: 3 };
  const kept = JSON.parse(run(taken, "json").text);
  ok(kept.export === "theirs" && kept.export_2 === "also theirs" && kept.export_original === 3 && kept.export_3.format_version === 1,
    "json: no key of the tree is overwritten or renamed");
  const zone = process.env.TZ;
  for (const [tz, header, message, file] of [
    ["Asia/Kolkata", "2026-03-06 01:30 (UTC+05:30)", "2026-03-04 15:31", "2026-03-06"],
    ["America/New_York", "2026-03-05 15:00 (UTC-05:00)", "2026-03-04 05:01", "2026-03-05"]]) {
    process.env.TZ = tz;
    const local = api.formatChatExport(linear, { format: "markdown", now: new Date("2026-03-05T20:00:00Z") });
    ok(local.text.includes("- Exported: " + header + "\n") && local.text.includes("## You - " + message) &&
      local.fileName.endsWith(file + ".md"), "time zone: " + tz);
  }
  process.env.TZ = zone;
  ok(run(linear, "html").text.includes("<p>Exported: 2026-03-05 08:00 (UTC+00:00)<br>"), "time zone: offset in the html header");

  // ---- warnings
  const many = run({ chat_messages: Array.from({ length: 60 }, (_, i) => (
    { uuid: uid(i + 1), parent_message_uuid: "gone", content: [] })) }, "json", { allVersions: true }).stats.warnings;
  ok(many.length === 51 && many[50] === "and 10 more warnings", "warnings: at most 50 and a count");
  const wide = run({ current_leaf_message_uuid: uid(1), chat_messages: [{ uuid: uid(1), content: [
    use("artifacts", { command: "update", id: "i", title: "a".repeat(186) + "\u{1F33F}".repeat(5000) })] }] }, "markdown").stats.warnings[0];
  ok(wide.length <= 200 && wide.endsWith("...") && !/[\ud800-\udbff](?![\udc00-\udfff])/.test(wide),
    "warnings: cut to 200 characters, no half character");
}

// A small block reader of its own: is "## You" outside every code block?
function headingSurvives(md) {
  let fence = null, inList = false, comment = false;
  for (const line of md.split("\n")) {
    if (comment) { comment = !line.includes("-->"); continue; }
    if (fence) {
      const ended = (fence.quote && !line.startsWith(">")) || (fence.list && /^\S/.test(line));
      const inner = line.replace(/^[ >]*/, "").trim();
      if (!ended && inner.startsWith(fence.mark) && inner === inner[0].repeat(inner.length)) { fence = null; continue; }
      if (!ended) continue;
      fence = null;
    }
    if (line.startsWith("<!--")) { comment = !line.includes("-->"); continue; }
    if (line.startsWith("## You")) return true;
    const m = /^([ \t>]*(?:(?:[-+*]|\d+[.)])[ \t]+)*[ \t]*)(`{3,}|~{3,})/.exec(line);
    if (/^\s*([-+*]|\d+[.)])\s/.test(line)) inList = true;
    else if (/^[^\s`~]/.test(line) && md.includes("\n\n" + line)) inList = false;
    if (m) fence = { mark: m[2], quote: m[1].includes(">"), list: /[-+*)]|\d\./.test(m[1]) || (inList && m[1].length > 0) };
  }
  return false;
}

// Both sides of every limit.
function runLimits(api, ok) {
  const run = (tree, format, extra = {}) => api.formatChatExport(tree, { format, now: NOW, ...extra });
  const chat = (...contents) => ({ name: "l", current_leaf_message_uuid: uid(contents.length), chat_messages: contents.map((content, i) => (
    { uuid: uid(i + 1), parent_message_uuid: i ? uid(i) : ROOT_UUID, sender: "assistant", content })) });
  const warned = (r, re) => r.stats.warnings.filter((w) => re.test(w)).length;

  const table = (rows) => ({ type: "text", text: "|h".repeat(10) + "|\n" + "|-".repeat(10) + "|\n" + "|c|\n".repeat(rows) });
  let r = run(chat([table(9999)]), "html");
  ok(count(r.text, "<tr>") === 10000 && !r.text.includes("<pre>") && warned(r, /table size/) === 0, "limit: 100000 table cells fit");
  r = run(chat([table(10001)]), "html");
  ok(count(r.text, "<tr>") === 10000 && r.text.includes("<pre><code>|c|\n|c|</code></pre>") && warned(r, /table size/) === 1,
    "limit: further rows are plain text");
  r = run(chat([table(5999)], [table(5999)], [table(1)]), "html");
  ok(count(r.text, "<tr>") === 10000 && count(r.text, "<table>") === 2 && count(r.text, "<pre>") === 2 && warned(r, /table size/) === 1,
    "limit: table cells are counted per document");

  const call = (input, id = "c") => ({ type: "tool_use", id, name: "artifacts", input });
  const body = "x".repeat(999998);
  const versions = (n) => chat([call({ command: "create", id: "a", content: body + "01" })],
    ...Array.from({ length: n - 1 }, (_, i) => [call({ command: "rewrite", id: "a", content: body + String(i + 2).padStart(2, "0") })]));
  r = run(versions(6), "markdown");
  ok(count(r.text, body) === 6 && warned(r, /artifact size/) === 0, "limit: five versions of 1 MB and the last one fit");
  r = run(versions(8), "markdown");
  ok(count(r.text, body) === 6 && r.text.includes(body + "05") && !r.text.includes(body + "06") && r.text.includes(body + "08") &&
    count(r.text, "content left out") === 2 && count(r.text, "(rewritten)") === 7 && warned(r, /artifact size/) === 1,
  "limit: past it replaced versions are named, the last one is printed");
  const finals = (n) => chat(...Array.from({ length: n }, (_, i) => [call({ command: "create", id: "a" + i, content: body + "00" })]));
  r = run(finals(20), "markdown");
  ok(count(r.text, body) === 20 && warned(r, /artifact size/) === 0, "limit: 20 MB of last versions fit");
  r = run(finals(21), "markdown");
  ok(count(r.text, body) === 20 && warned(r, /artifact size/) === 1, "limit: no more than 20 MB of artifacts");

  const distinct = (n) => chat(...Array.from({ length: n }, (_, i) => [call({ command: "create", id: "a" + i, content: "old" })]),
    [call({ command: "update", id: "a" + (n - 1), old_str: "old", new_str: "new" })]);
  r = run(distinct(500), "markdown");
  ok(r.text.includes("```\nnew\n```") && r.stats.warnings.length === 0, "limit: 500 artifacts are replayed");
  r = run(distinct(501), "markdown");
  ok(!r.text.includes("```\nnew\n```") && warned(r, /more than 500 artifacts/) === 1 && warned(r, /no earlier content/) === 1,
    "limit: the 501st is printed but not replayed");

  let fileId = 0;
  const file = (name, input) => { const id = "f" + ++fileId; return [{ type: "tool_use", id, name, input }, { type: "tool_result", tool_use_id: id, content: [] }]; };
  const rewrites = (n) => chat(...Array.from({ length: n }, () => file("Write", { file_path: "/a.txt", content: body })));
  r = run(rewrites(8), "markdown");
  ok(count(r.text, body) === 6 && count(r.text, "content left out") === 2 && warned(r, /artifact size/) === 1, "limit: written files share the size limit");
  const pairs = chat(...Array.from({ length: 40 }, (_, i) => [...file("Write", { file_path: "/a.txt", content: "version " + i + ";" + body }), ...file("Edit", { file_path: "/a.txt", old_string: "not there", new_string: "" })]));
  r = run(pairs, "markdown");
  ok(r.text.includes("version 39;") && !r.text.includes("version 20;") && r.text.length < 7e6, "limit: the newest version of a file survives, the total stays near 5 MB, also with changes in between that cannot be shown");

  const updates = (n) => chat([call({ command: "create", id: "a", content: "x".repeat(999970) + "E" })],
    ...Array.from({ length: n }, () => [call({ command: "update", id: "a", old_str: "E", new_str: "E" })]));
  r = run(updates(100), "markdown");
  ok(warned(r, /replay limit/) === 0, "limit: 100 updates of 1 MB are applied");
  r = run(updates(101), "markdown");
  ok(warned(r, /replay limit/) === 1, "limit: the next update is not applied");

  const nest = (n) => { let o = {}; for (let i = 1; i < n; i++) o = { a: o }; return o; };
  const deep = (n) => chat([{ type: "tool_use", id: "d", name: "t", input: nest(n) },
    { type: "tool_result", tool_use_id: "d", name: "t", content: nest(n) }]);
  for (const format of ["markdown", "html"]) {
    r = run(deep(200), format, { tools: true });
    ok(r.stats.warnings.length === 0 && !r.text.includes("left out"), "limit: 200 levels are printed, " + format);
    r = run(deep(201), format, { tools: true });
    ok(count(r.text, "(left out: nested too deeply or too large)") === 2 && warned(r, /nested too deeply/) === 2,
      "limit: 201 levels become a note, " + format);
    const attempt = () => { try { return run(deep(100000), format, { tools: true }).text.includes("left out"); } catch { return false; } };
    ok(attempt(), "limit: 100000 levels do not throw, " + format);
  }
  r = run(deep(190), "json");
  ok(r.text.startsWith("{\n  \"") && r.stats.warnings.length === 0, "limit: json is indented");
  r = run(deep(1000), "json");
  ok(r.text.startsWith("{\"") && warned(r, /written on one line/) === 1 && JSON.parse(r.text).chat_messages.length === 1,
    "limit: deep json is written on one line");
  let message = "";
  try { run(deep(100000), "json"); } catch (e) { message = e.message; }
  ok(message === "the chat data is nested too deeply or is too large for JSON", "limit: hopeless json throws one clear error");
}

// Kept out of the mutant runs: timing.
const CPU_LIMIT = 5000;
function runTiming(api, ok) {
  const chunk = "const value = compute(input, \"text\"); // <tag> & more\n".repeat(120);
  const messages = [];
  for (let i = 1; i <= 500; i++) {
    messages.push({ uuid: uid(i), parent_message_uuid: i === 1 ? ROOT_UUID : uid(i - 1), sender: i % 2 ? "human" : "assistant",
      created_at: "2026-01-01T00:00:00Z", index: i, content: [{ type: "text", text: `Step **${i}** with _care_.\n\n- one\n- two\n\n\`\`\`js\n${chunk}\`\`\`` }] });
  }
  const big = { name: "big", current_leaf_message_uuid: uid(500), chat_messages: messages };
  const timed = (label, fn, limit) => {
    // CPU time: a busy machine delays us, it does not make us work more.
    const before = process.cpuUsage();
    const result = fn();
    const used = process.cpuUsage(before);
    const ms = Math.round((used.user + used.system) / 1000);
    ok(ms < limit, `timing: ${label} in ${ms} ms CPU (limit ${limit})`);
    return result;
  };
  for (const format of ["markdown", "html", "json"]) {
    const r = timed(`500 messages, ${format}`, () => api.formatChatExport(big, { format, now: NOW, allVersions: true }), CPU_LIMIT);
    ok(r.stats.messages === 500 && r.text.length > 3e6, `timing: ${format} output is complete (${(r.text.length / 1e6).toFixed(1)} MB)`);
  }
  const growing = Array.from({ length: 600 }, (_, i) => "`".repeat(i + 1)).join("a");
  const hostile = {
    "stars": "*".repeat(100000), "star words": "*a ".repeat(40000), "openers and closers": "a*".repeat(40000),
    "mixed delimiters": "*_a ".repeat(20000) + " b_* ".repeat(20000), "underscores": "_".repeat(100000),
    "backticks": "`".repeat(100000), "growing backtick runs": growing, "tildes": "~~a".repeat(30000),
    "open brackets": "[".repeat(100000), "link starts": "[a](".repeat(30000), "image starts": "![".repeat(50000),
    "title starts": "[a](u \"".repeat(15000), "autolink starts": "<http:".repeat(20000), "pipes": "|".repeat(100000),
    "wide table": "|a".repeat(5000) + "|\n" + "|-".repeat(5000) + "|\n" + "|x|\n".repeat(5000),
    "narrow table": "|a".repeat(64) + "|\n" + "|-".repeat(64) + "|\n" + "|\n".repeat(5000),
    "quote markers": "> ".repeat(50000), "list markers": "* + ".repeat(20000),
    "nested list": Array.from({ length: 1500 }, (_, i) => " ".repeat(i) + "- x").join("\n"),
    "nested quotes": Array.from({ length: 1500 }, (_, i) => ">".repeat(i % 60 + 1) + " x").join("\n"),
    "spaces": "a" + " ".repeat(100000) + "b\n- " + " ".repeat(100000) + "\u2028x",
    "heading hashes": "# " + "#".repeat(100000) + "a", "open fences": "```\n~~~\n".repeat(20000)
  };
  for (const [label, text] of Object.entries(hostile)) {
    const t = { name: text.slice(0, 2000), current_leaf_message_uuid: uid(1), chat_messages: [
      { uuid: uid(1), parent_message_uuid: ROOT_UUID, sender: "human", content: [{ type: "text", text }] }] };
    const html = timed(`hostile ${label}`, () => {
      api.formatChatExport(t, { format: "markdown", now: NOW });
      return api.formatChatExport(t, { format: "html", now: NOW }).text;
    }, CPU_LIMIT);
    ok(inspectHtml(html).length === 0, `timing: hostile ${label} stays inside the allowlist`);
  }
}

// ---- browser -----------------------------------------------------------------

async function runBrowser(api, ok, chromium) {
  const requests = [];
  const server = createServer((req, res) => { requests.push(req.url); res.end("x"); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const local = "http://127.0.0.1:" + server.address().port;
  const dir = mkdtempSync(join(tmpdir(), "cdb-chat-export-"));
  const dump = (html, file) => {
    writeFileSync(join(dir, file), html);
    return new Promise((done, fail) => execFile(chromium, [
      "--headless", "--disable-gpu", "--no-sandbox", "--user-data-dir=" + join(dir, "profile-" + file),
      "--virtual-time-budget=3000", "--dump-dom", "file://" + join(dir, file)
    ], { maxBuffer: 64 * 1024 * 1024, timeout: 180000 }, (err, stdout) => (err ? fail(err) : done(stdout))));
  };
  const probe = "<script>setTimeout(function(){var p=document.createElement('pre');p.id='probe';" +
    "p.textContent=['pwned '+String(window.__pwned),'active '+document.querySelectorAll('script:not(#p),img,iframe,object,embed,svg,link,form,base').length].join('\\n');" +
    "document.body.appendChild(p)},500)</script>";
  // Without the CSP, so that only the escaping stands between the chat and the engine.
  const probed = (html) => html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, "")
    .replace("</body>", probe.replace("<script>", "<script id=\"p\">") + "</body>");
  try {
    // controls: the probe does see a script run and a request arrive
    const control = await dump("<body><script>window.__pwned=1</script><img src=\"" + local + "/control\">" +
      probe.replace("<script>", "<script id=\"p\">") + "</body>", "control.html");
    const seen = readProbe(control, "probe") || [];
    ok(seen[0] === "pwned 1" && requests.includes("/control"), "browser: control page runs script and sends a request");
    requests.length = 0;

    const hostile = JSON.parse(JSON.stringify(fixture("hostile"))
      .replaceAll("https://evil.example", local).replaceAll("//evil.example", local.slice(5)));
    const html = api.formatChatExport(hostile, { format: "html", now: NOW, thinking: true, tools: true }).text;
    ok(html.includes(local + "/pixel.gif"), "browser: the hostile export points at the local server");
    const result = readProbe(await dump(probed(html), "probed.html"), "probe") || [];
    ok(result[0] === "pwned undefined", "browser: no script from the chat ran (CSP removed)");
    ok(result[1] === "active 0", "browser: no active or loading element in the document");
    await dump(html, "export.html");
    ok(requests.length === 0, "browser: no request left the page" + (requests.length ? " " + requests.join(" ") : ""));
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); // Chromium may still be writing
  }
}

// ---- run ---------------------------------------------------------------------

let pass = 0, fail = 0, skipped = false;
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n); } };
const api = load(SOURCE);

console.log("\nA. Formatter");
runChecks(api, ok);

console.log("\nB. Limits");
runLimits(api, ok);

console.log("\nC. Size and hostile input timing");
runTiming(api, ok);

// The failed checks of a mutant. Stops as soon as `enough` says so: a full pass
// for every one of some fifty mutants is too slow on a busy machine.
function failures(source, enough, options) {
  const failed = [], stop = new Error("enough");
  try {
    runChecks(load(source), (c, n) => {
      if (c) return;
      failed.push(n);
      if (enough(failed)) throw stop;
    }, options);
  } catch (e) {
    if (e !== stop) failed.push("threw: " + e.message);
  }
  return failed;
}

console.log("\nD. Mutants: each must fail the named checks");
const MUTANTS = [
  ["title not escaped", "var title = esc(oneLine(tree.name) || \"Untitled chat\");", "var title = oneLine(tree.name) || \"Untitled chat\";",
    ["security: title escaped", "security: no <script"]],
  ["no link scheme filter", "return url.length <= MAX_URL && /^(?:https?:\\/\\/|mailto:)/i.test(url) &&", "return url.length <= MAX_URL &&",
    ["security: no javascript: or data: in href or src", "security: allowlist of elements and attributes"]],
  ["artifact replay skipped", "next.content = pieces.join(\"\") + prev.content.slice(from);",
    "next.content = prev.content;", ["artifacts: replayed to the state at each point (tools off)"]],
  ["artifact state shared between branches", "var state = parentState || Object.create(null);",
    "var state = parentState || states.shared || (states.shared = Object.create(null)); usesArtifacts = false;",
    ["artifacts: another version does not see its sibling's content"]],
  ["file tools not known", "Write: [\"file_path\", \"content\"], ", "", ["files: the text of every written file"]],
  ["older file tools not known", "create_file: [\"path\", \"file_text\"]", "create_file: [\"file_path\", \"content\"]", ["files: the text of every written file"]],
  ["replace_all ignored", "b.input.replace_all === true", "false", ["files: the text of every written file"]],
  ["file state not carried on", "some(writesFileOrArtifact)", "some(function (b) { return isObject(b) && b.name === \"artifacts\"; })", ["files: a sibling version does not change"]],
  ["marks of a connector ignored", "if (b.is_mcp_app || b.mcp_server_url || b.mcp_server_uuid) return \"connector\";", "",
    ["files: a connector's tool is no file of Claude's: {\"mcp_server_url\":\"https://x.example\"}"]],
  ["marks lose against the origin", "if (b.is_mcp_app || b.mcp_server_url || b.mcp_server_uuid) return \"connector\";",
    "if (b.tool_origin !== \"first_party\" && (b.is_mcp_app || b.mcp_server_url || b.mcp_server_uuid)) return \"connector\";", ["files: a connector's tool is no file of Claude's: {\"is_mcp_app\":true,\"tool_origin\""]],
  ["app mark ignored", "b.is_mcp_app || ", "", ["files: a connector's tool is no file of Claude's: {\"is_mcp_app\":true}"]],
  ["server id ignored", " || b.mcp_server_uuid)", ")", ["files: a connector's tool is no file of Claude's: {\"mcp_server_uuid\":\"u\"}"]],
  ["integration name ignored", "return !isSet(b.integration_name) || b.integration_name === OWN_NAMES[b.name] ? \"own\" : \"unknown\";", "return \"own\";", ["files: a connector's tool is no file of Claude's: {\"integration_name\"", "files: a tool that may be a connector's"]],
  ["Claude's names not known", " || b.integration_name === OWN_NAMES[b.name]", "", ["files: Write named"]],
  ["any of Claude's names for any tool", "b.integration_name === OWN_NAMES[b.name]", "b.integration_name === \"Claude Code\" || b.integration_name === \"File Creation\"", ["files: each of the two names"]],
  ["name compared loosely", "b.integration_name === OWN_NAMES[b.name]", "str(b.integration_name).toLowerCase().indexOf(str(OWN_NAMES[b.name]).toLowerCase()) === 0", ["files: a name that is only like it"]],
  ["Claude's name before the marks", "    if (b.is_mcp_app ||", "    if (isSet(b.integration_name) && b.integration_name === OWN_NAMES[b.name]) return \"own\";\n    if (b.is_mcp_app ||", ["files: Claude's name does not help"]],
  ["result of another tool accepted", "if (call && replay.foreign[\"$\" + str(b.id)])", "if (false)", ["files: a result of another tool"]],
  ["gap not named", "if (!call && whose === \"unknown\" && !opts.tools && filePathOf(b)) {", "if (false) {", ["files: a tool that may be a connector's", "files: a new name or an unknown shape"]],
  ["gap named with tool calls too", "whose === \"unknown\" && !opts.tools &&", "whose === \"unknown\" &&", ["files: with tool calls that call is there"]],
  ["certain connectors noted", "!call && whose === \"unknown\"", "!call && whose !== \"own\"", ["files: a call that is certainly a connector's"]],
  ["every unknown tool noted", "!opts.tools && filePathOf(b))", "!opts.tools)", ["files: nor does a tool that writes no file"]],
  ["integration name before the origin", "if (isSet(b.tool_origin)) {", "if (isSet(b.integration_name) && b.integration_name !== OWN_NAMES[b.name]) return \"unknown\";\n    if (isSet(b.tool_origin)) {", ["files: Claude's own tool"]],
  ["unknown origin trusted", "return b.tool_origin === \"first_party\" ? \"own\"", "return b.tool_origin !== \"third_party\" ? \"own\"", ["files: an unknown shape"]],
  ["odd origin skipped", "if (isSet(b.tool_origin)) {", "if (str(b.tool_origin)) {", ["files: an unknown shape"]],
  ["last printed version forgotten", ", part: prev.part }", " }", ["files: past the size limit the newest version"]],
  ["version replaced for all branches at once", "    state[key] = next;\n    return part;", "    if (prev && prev.part) prev.part.gone = true;\n    state[key] = next;\n    return part;", ["branches: a text that only one branch replaces"], ["p.last && total", "!p.gone && total"]],
  ["every version counts as the newest", "if (goesOn[m.uuid]) return;", "", ["branches: a file changed differently"]],
  ["newest versions not marked", "state[k].part.last = true;", "state[k].part.last = false;", ["branches: a file changed differently", "files: past the size limit the newest version"]],
  ["result not asked for", "if (input.file && !failed) return unseen(", "if (false) return unseen(", ["files: a call without a result"]],
  ["results of the own message only", "order.forEach(function (m) {\n      list(m.content).forEach(function (b) {\n        if (!isObject(b) || b.type !== \"tool_result\"",
    "order.forEach(function (m) {\n      list(m.content).forEach(function (b) {\n        if (!list(m.content).some(function (u) { return isObject(u) && u.id === b.tool_use_id; })) return;\n        if (!isObject(b) || b.type !== \"tool_result\"", ["files: the result counts wherever"]],
  ["later success hides a failure", "else if (!out[id]) out[id] = \"ok\";", "else out[id] = \"ok\";", ["files: two results for one call"]],
  ["search by indexOf", "    var m = what.length, k = 0, i;\n    if (!m || m > text.length) return;",
    "    var m = what.length, k = 0, i;\n    if (!m || m > text.length) return;\n    for (i = 0; (i = text.indexOf(what, i)) >= 0; i += m) if (each(i) === false) return;\n    return;", ["work: a long search text", "work: a long search text that almost fits costs steps in line with its length (artifact"]],
  ["matches overlap", "        k = 0;\n      }", "        k = back[k - 1];\n      }", ["files: replacing everywhere goes left to right"]],
  ["every edit replaces everywhere", "return input.everywhere === true;", "return true;", ["files: a plain edit replaces the first match only"]],
  ["missing text is a deletion", "if (input.file && (typeof input.old_str !== \"string\" || typeof input.new_str !== \"string\")) {", "if (false) {", ["files: a missing text of an edit"]],
  ["work of a replacement not counted", "newStr.length + MATCH_COST", "newStr.length", ["work: each replacement counts"]],
  ["language not checked", "var m = /^[A-Za-z0-9_+#.\\-]{1,30}$/.exec(str(s));", "var m = [str(s)];", ["artifacts: a language that is no plain word"]],
  ["cancelled call shown", "else if (b.cancelled === true) out[id] = \"was cancelled\";", "", ["files: a failed and a cancelled call"]],
  ["shown file repeated as a call", "shown[\"$\" + b.id] = true;\n            return;", "", ["files: with tool calls a shown file is not repeated"]],
  ["call without a text dropped", "if (file.content !== null) {", "if (true) {", ["files: with tool calls the ones without a text"]],
  ["silent about an unknown text", "(input.hint ? \"; \\\"Include tool calls\\\" shows the \" + (verb ? \"call\" : \"change\") : \"\")", "\"\"", ["files: a change whose text is unknown"]],
  ["stale text after a lost change", "      if (prev) state[key] = { title: next.title, type: \"\", language: next.language, content: null, part: prev.part };\n", "", ["files: after a change that does not fit"]],
  ["file and artifact share a name", "(input.file ? \"file$\" : \"$\") + id", "\"$\" + id", ["files: a file and an artifact of the same name"]],
  ["replace_all without a limit", "replay.work += newStr.length + MATCH_COST;\n", "", ["files: replacing everywhere counts"]],
  ["fixed code fence", "var ticks = new Array(longest + 2).join(\"`\");", "var ticks = \"```\";",
    ["blocks: the fence is longer than the backticks inside", "security: markdown fence outgrows the attachment's"]],
  ["no cycle guard on the path", "if (seen[m.uuid]) { warnings.add(\"the message chain contains a loop\"); break; }",
    "if (path.length > 50) break;", ["damaged: cycle on the path"]],
  ["no HTML escaping", ".replace(/[&<>\"']/g, function (c) { return ENTITIES[c]; });", ";",
    ["security: no <script", "security: no on...= attribute", "renderer: 4000 random inputs stay inside the allowlist"]],
  ["fence closed wherever it opened", "return fenceMark && !boxes.length ? text", "return fenceMark ? text",
    ["fence: stopped inside a list (A)", "fence: stopped inside a quote"]],
  ["list markers not followed", "var item = m ? null : MARKER.exec(tail);", "var item = null;",
    ["fence: complete fence on a marker line (B)"]],
  ["file: links allowed", "(?:https?:\\/\\/|mailto:)/i.test(url)", "(?:https?:\\/\\/|mailto:|file:)/i.test(url)",
    ["security: allowlist of elements and attributes"]],
  ["no URL character filter", "!/[\\u0000-\\u0020\\u007f-\\u009f\\s\"<>`]/.test(url);", "true;",
    ["links: a URL with a blank is not a link"]],
  ["local time read as UTC", "pad(d.getHours())", "pad(d.getUTCHours())", ["time zone: Asia/Kolkata"]],
  ["no index tie-break", "if (x !== y) return x - y;\n    x = str(a.uuid)", "x = str(a.uuid)", ["versions: index breaks a tie"]],
  ["fence length ignored", "t.length < mark.length", "false", ["fence: shorter fence inside"]],
  ["warnings not counted", "if (this.list.length < MAX_WARNINGS)", "if (true)", ["warnings: at most 50"]]
];
for (const [label, find, replace, expected, second] of MUTANTS) {
  if (second && SOURCE.split(second[0]).length !== 2) { ok(false, `mutant "${label}": its second anchor is not in the source exactly once`); continue; }
  if (SOURCE.split(find).length !== 2) { ok(false, `mutant "${label}": its anchor is not in the source exactly once`); continue; }
  const wanted = (failed) => expected.every((e) => failed.some((f) => f.startsWith(e)));
  const failed = failures((second ? SOURCE.replace(second[0], () => second[1]) : SOURCE).replace(find, () => replace), wanted,
    { fuzz: expected.some((e) => e.startsWith("renderer: 4000")) });
  const caught = expected.every((e) => failed.some((f) => f.startsWith(e)));
  ok(caught, `mutant "${label}" fails: ${expected.join("; ")}`);
}

console.log("\nE. Every escaping call, replaced one at a time by String()");
// These two only ever get our own words, numbers and dates.
const OUR_WORDS = ["headingText(msg)", "p.verb"];
const sinks = [...SOURCE.matchAll(/(?<![A-Za-z]|function )(esc|mdEscape)\(/g)];
ok(sinks.length > 25, `${sinks.length} calls found`);
for (const sink of sinks) {
  const rest = SOURCE.slice(sink.index + sink[0].length);
  const line = SOURCE.slice(0, sink.index).split("\n").length;
  let depth = 1, end = 0;
  for (; end < rest.length && depth; end++) depth += rest[end] === "(" ? 1 : rest[end] === ")" ? -1 : 0;
  const call = `${sink[1]}(${rest.slice(0, end)}`;
  if (OUR_WORDS.includes(rest.slice(0, end - 1))) { console.log(`  note line ${line} ${call}: our own text only`); continue; }
  const failed = failures(SOURCE.slice(0, sink.index) + "String(" + rest, () => true, { fuzz: false });
  ok(failed.length > 0, `line ${line} ${call}: caught by: ${(failed[0] || "nothing").split("\n")[0]}`);
}

console.log("\nF. Headless Chromium");
const chromium = findChromium();
if (!chromium) {
  skipped = true;
  console.log("  SKIP no Chromium found");
} else {
  await runBrowser(api, ok, chromium);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : skipped ? SKIP_EXIT : 0);
