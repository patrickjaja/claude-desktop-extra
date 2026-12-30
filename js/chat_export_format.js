/*
 * chat_export_format.js - turns a claude.ai chat tree into an export file
 * (Markdown, HTML or JSON). Pure functions: no DOM, no network, no timers, no
 * globals. A page script embeds this file inside its own IIFE and uses the
 * local `chatExportFormat`; Node harnesses get it through module.exports.
 *
 *   chatExportFormat.formatChatExport(tree, opts)
 *     -> { fileName, mime, text, stats }
 *
 * opts (all optional except format):
 *   format       "markdown" | "html" | "json"
 *   allVersions  false: only the version on screen; true: every branch
 *   thinking     false: leave thinking blocks out
 *   tools        false: leave tool calls and results out
 *   now          Date of the export (default: new Date())
 * thinking and tools do not apply to JSON, which is the data as received.
 * Artifacts are always exported: they are the reply's product. So are the files
 * a reply writes with the tools Write / Edit and create_file / str_replace:
 * each call that has a result shows the whole file as the file tools left it. What
 * a shell command does to a file, or a file made that way, is not in the chat data.
 *
 * Input: the JSON of GET .../chat_conversations/<id>?tree=True&
 * rendering_mode=messages&render_all_tools=true
 *   { name, uuid, model, created_at, updated_at, current_leaf_message_uuid,
 *     chat_messages: [ { uuid, parent_message_uuid, sender ("human" |
 *       "assistant"), index, created_at, stop_reason, truncated, text,
 *       content: [ block ], attachments: [ { file_name, file_size,
 *       extracted_content } ], files / files_v2: [ { file_kind, file_name,
 *       file_uuid, size_bytes } ] } ] }
 * parent_message_uuid of a first message is the root sentinel
 * 00000000-0000-4000-8000-000000000000. Every field may be missing; unknown
 * fields and block types are tolerated.
 *
 * Throws, and nothing else does:
 *   - unknown format
 *   - a tree without a chat_messages array
 *   - format "json" only: data nested too deeply to serialise at all
 *     ("the chat data is nested too deeply or is too large for JSON")
 *
 * Output: text is the whole file; fileName is safe to hand to a download
 * (no separators, control or bidi characters or leading dots, at most 160
 * UTF-8 bytes); stats = { format, messages (exported), totalMessages,
 * branchPoints, artifacts and files (artifact and file calls shown), warnings:
 * [string] }.
 * A missing leaf, a missing parent, a cycle, an artifact update that does not
 * apply or a reached limit is a warning, never an exception. Warnings contain
 * chat-derived text (at most 200 characters each, at most 50 and a count of
 * the rest): a page must show them as text, never as markup.
 * Times are local time; the Exported line names the UTC offset in force at
 * the time of the export.
 * JSON: the tree as received plus our "export" object. A tree that already has
 * that key keeps it, and ours is named "export_2" (or the next free number).
 * JSON nested deeper than 200 levels is written without indentation.
 *
 * Limits, far above what a real chat holds (each leaves a warning):
 *   - tool input or result nested deeper than 200 levels: a note instead
 *   - HTML tables: 100000 cells per document, further rows as plain text
 *   - artifacts, files included: past 5000000 printed characters, replaced versions are only
 *     named, the last version of each artifact is still printed (up to
 *     20000000); 500 artifacts and files are replayed per
 *     chat; updates stop being
 *     applied after 100000000 characters of replay work, searching included
 *
 * HTML: every string from the chat is escaped; the only markup is what this
 * file writes. Links only for http:, https: and mailto:. No script, no remote
 * resource; a CSP meta tag forbids both. Bidirectional control characters in
 * chat text are left as they are.
 *
 * Markdown: message text is passed through unchanged (an unfinished top-level
 * code fence is closed). Raw HTML in a message stays raw, so an unclosed
 * <!-- or <script> can hide the messages after it in a viewer that renders
 * HTML, and a message can contain lines that look like our headings.
 *
 * ES5 syntax only, ASCII only.
 */
var chatExportFormat = (function () {
  "use strict";

  var ROOT_UUID = "00000000-0000-4000-8000-000000000000";
  var FORMAT_VERSION = 1;
  var MAX_DEPTH = 16;      // nesting of quotes and lists
  var MAX_COLUMNS = 64;    // table columns
  var MAX_URL = 2048;
  var MAX_WARNINGS = 50;
  var MAX_NAME_BYTES = 120; // title part of the file name
  var MAX_WARNING_CHARS = 200;
  var MAX_JSON_DEPTH = 200;
  var LIMITS = {
    tableCells: 100000,        // per HTML document
    artifactChars: 5000000,    // printed artifact content, then only last versions
    artifactHardChars: 20000000,
    artifacts: 500,            // distinct artifacts replayed
    replayChars: 100000000     // characters handled by artifact and file updates
  };

  // ---- small helpers -------------------------------------------------------

  function isObject(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function str(v) { return typeof v === "string" ? v : ""; }
  function list(v) { return Array.isArray(v) ? v : []; }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }

  function formatDate(d) {
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function formatTime(value) {
    // duck typed: a Date from another realm is not `instanceof Date` here
    var d = value && typeof value.getTime === "function" ? value : new Date(str(value));
    if (isNaN(d.getTime())) return "";
    return formatDate(d) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  function formatSize(n) {
    if (typeof n !== "number" || !isFinite(n) || n < 0) return "";
    if (n < 1024) return n + " B";
    if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
    return (n / 1048576).toFixed(1) + " MB";
  }
  function oneLine(s) { return str(s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\s]+/g, " ").trim(); }
  function splitLines(s) { return s.split(/\r\n|\r|\n/); }
  // Without recursion: true when the value nests deeper than MAX_JSON_DEPTH.
  function tooDeep(value) {
    var stack = [value], depths = [0];
    while (stack.length) {
      var v = stack.pop(), depth = depths.pop();
      if (v === null || typeof v !== "object") continue;
      if (depth >= MAX_JSON_DEPTH) return true;
      var keys = Object.keys(v);
      for (var i = 0; i < keys.length; i++) {
        stack.push(v[keys[i]]);
        depths.push(depth + 1);
      }
    }
    return false;
  }
  function pretty(v, warnings) {
    if (typeof v === "string") return v;
    try {
      if (!tooDeep(v)) {
        var out = JSON.stringify(v, null, 2);
        return out === undefined ? "" : out;
      }
    } catch (e) { /* falls through to the note */ }
    warnings.add("a tool input or result is nested too deeply or is too large and was left out");
    return "(left out: nested too deeply or too large)";
  }

  function Warnings() { this.list = []; this.extra = 0; }
  Warnings.prototype.add = function (text) {
    if (text.length > MAX_WARNING_CHARS) {
      text = text.slice(0, MAX_WARNING_CHARS - 3).replace(/[\ud800-\udbff]$/, "") + "...";
    }
    if (this.list.length < MAX_WARNINGS) this.list.push(text);
    else this.extra++;
  };
  Warnings.prototype.once = function (text) {
    if (this.list.indexOf(text) < 0) this.add(text);
  };
  Warnings.prototype.result = function () {
    return this.extra ? this.list.concat(["and " + this.extra + " more warnings"]) : this.list;
  };

  // ---- tree ----------------------------------------------------------------

  function timeOf(m) {
    var t = Date.parse(str(m.created_at));
    return isNaN(t) ? 0 : t;
  }

  function compareMessages(a, b) {
    var x = timeOf(a), y = timeOf(b);
    if (x !== y) return x - y;
    x = typeof a.index === "number" ? a.index : 0;
    y = typeof b.index === "number" ? b.index : 0;
    if (x !== y) return x - y;
    x = str(a.uuid); y = str(b.uuid);
    return x === y ? 0 : (x < y ? -1 : 1);
  }

  function buildTree(tree, warnings) {
    var byId = Object.create(null), all = [], kids = Object.create(null);
    list(tree.chat_messages).forEach(function (m, i) {
      if (!isObject(m) || !str(m.uuid)) { warnings.add("message " + i + " has no uuid and was skipped"); return; }
      if (byId[m.uuid]) { warnings.add("duplicate message uuid " + oneLine(m.uuid) + " skipped"); return; }
      byId[m.uuid] = m;
      all.push(m);
    });
    all.forEach(function (m) {
      var p = str(m.parent_message_uuid) || ROOT_UUID;
      (kids[p] || (kids[p] = [])).push(m);
      if (p !== ROOT_UUID && !byId[p]) warnings.add("message " + oneLine(m.uuid) + " has a missing parent");
    });
    var branchPoints = 0;
    Object.keys(kids).forEach(function (p) {
      kids[p].sort(compareMessages);
      if (kids[p].length > 1) branchPoints++;
    });
    return { byId: byId, all: all, kids: kids, branchPoints: branchPoints };
  }

  function visiblePath(tree, t, warnings) {
    if (!t.all.length) return [];
    var leaf = t.byId[str(tree.current_leaf_message_uuid)];
    if (!leaf) {
      warnings.add("the current message is not in the chat data; exported the path to the newest message");
      leaf = t.all.slice().sort(compareMessages)[t.all.length - 1];
    }
    var path = [], seen = Object.create(null), m = leaf;
    while (m) {
      if (seen[m.uuid]) { warnings.add("the message chain contains a loop"); break; }
      seen[m.uuid] = true;
      path.push(m);
      var p = str(m.parent_message_uuid);
      m = p && p !== ROOT_UUID ? t.byId[p] : null;
    }
    return path.reverse();
  }

  // Depth first, children oldest first, without recursion (chats are long chains).
  function allPaths(t, warnings) {
    var order = [], seen = Object.create(null);
    function walk(start) {
      var stack = [start];
      while (stack.length) {
        var m = stack.pop();
        if (seen[m.uuid]) continue;
        seen[m.uuid] = true;
        order.push(m);
        var c = t.kids[m.uuid];
        if (c) for (var i = c.length - 1; i >= 0; i--) stack.push(c[i]);
      }
    }
    var sorted = t.all.slice().sort(compareMessages);
    sorted.forEach(function (m) {
      var p = str(m.parent_message_uuid);
      if (!p || p === ROOT_UUID || !t.byId[p]) walk(m);
    });
    sorted.forEach(function (m) {
      if (!seen[m.uuid]) { warnings.add("the message chain contains a loop"); walk(m); }
    });
    return order;
  }

  // ---- artifacts -----------------------------------------------------------

  var TYPE_LANGUAGES = {
    "text/html": "html", "text/markdown": "markdown", "image/svg+xml": "svg",
    "application/vnd.ant.mermaid": "mermaid", "application/vnd.ant.react": "jsx"
  };

  function languageLabel(s) {
    var m = /^[A-Za-z0-9_+#.\-]{1,30}$/.exec(str(s));
    return m ? m[0] : "";
  }

  // The tools that write a file, by the names of their input fields. Write measured live
  // 2026-12-30; Edit and the older pair read in upstream's page code. A call answers as
  // an artifact command, null when it is none.
  var FILE_TOOLS = {
    Write: ["file_path", "content"], create_file: ["path", "file_text"],
    Edit: ["file_path", "old_string", "new_string"], str_replace: ["path", "old_str", "new_str"]
  };
  var FILE_LANGUAGES = {
    md: "markdown", py: "python", js: "javascript", ts: "typescript", sh: "bash", yml: "yaml", htm: "html", txt: "text"
  };
  // A connector's tool can have the same name and mean something else. "own",
  // "connector" or "unknown", in upstream's order: the marks of a connector; then the
  // origin, when there is one; then the integration name. Claude's own tools carry one
  // too, each its own: "Claude Code" measured on Write and its result (2026-12-30),
  // "File Creation" read in upstream's code. Any other name, and any shape not known
  // here, is "unknown": connectors were recorded with nothing but their name.
  var OWN_NAMES = { Write: "Claude Code", Edit: "Claude Code", create_file: "File Creation", str_replace: "File Creation" };
  function isSet(v) { return v !== undefined && v !== null && v !== ""; }
  function whoseTool(b) {
    if (b.is_mcp_app || b.mcp_server_url || b.mcp_server_uuid) return "connector";
    if (isSet(b.tool_origin)) {
      return b.tool_origin === "first_party" ? "own" : (typeof b.tool_origin === "string" ? "connector" : "unknown");
    }
    return !isSet(b.integration_name) || b.integration_name === OWN_NAMES[b.name] ? "own" : "unknown";
  }
  function filePathOf(b) {
    return b.type === "tool_use" && own(FILE_TOOLS, str(b.name)) && isObject(b.input) ? str(b.input[FILE_TOOLS[b.name][0]]) : "";
  }
  function fileCall(b) {
    var path = filePathOf(b);
    if (!path || whoseTool(b) !== "own") return null;
    var f = FILE_TOOLS[b.name];
    var end = /\.([A-Za-z0-9]{1,10})$/.exec(path), ext = end ? end[1].toLowerCase() : "";
    var call = { file: true, id: path, title: path, language: own(FILE_LANGUAGES, ext) ? FILE_LANGUAGES[ext] : ext };
    if (f.length === 2) {
      call.command = "write";
      call.content = b.input[f[1]];
    } else {
      call.command = "update";
      call.old_str = b.input[f[1]];
      call.new_str = b.input[f[2]];
      call.everywhere = b.input.replace_all === true;
    }
    return call;
  }
  function writesFileOrArtifact(b) {
    return isObject(b) && (b.type === "tool_use" && b.name === "artifacts" || fileCall(b) !== null);
  }

  var MATCH_COST = 20; // replay work of one replacement beside its text

  // Calls each(position) for the places of `what` in `text`, left to right and not
  // overlapping, until it answers false. Knuth-Morris-Pratt: at most about two steps per
  // character of both, whatever they hold. indexOf can need their product.
  function eachMatch(text, what, each) {
    var m = what.length, k = 0, i;
    if (!m || m > text.length) return;
    var back = new Int32Array(m); // the longest start of `what` that ends at i, too
    for (i = 1; i < m; i++) {
      var w = what.charCodeAt(i);
      while (k && what.charCodeAt(k) !== w) k = back[k - 1];
      if (what.charCodeAt(k) === w) k++;
      back[i] = k;
    }
    for (i = 0, k = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      while (k && what.charCodeAt(k) !== c) k = back[k - 1];
      if (what.charCodeAt(k) === c) k++;
      if (k === m) {
        if (each(i - m + 1) === false) return;
        k = 0;
      }
    }
  }

  // replay is shared by the whole export: { work: characters handled so far, results:
  // what became of each call, foreign: results that are not of Claude's own tool, shown: calls whose text is printed }.
  function applyArtifact(state, input, failed, replay, warnings) {
    var command = str(input.command), id = str(input.id), noun = input.file ? "file" : "artifact";
    var key = (input.file ? "file$" : "$") + id; // "n" counts the entries and cannot collide with a key
    var prev = state[key] || null;
    var next = {
      title: str(input.title) || (prev ? prev.title : "") || id || "Untitled",
      type: str(input.type) || (prev ? prev.type : ""),
      language: str(input.language) || (prev ? prev.language : ""),
      content: prev ? prev.content : null
    };
    var part = { kind: "artifact", label: input.file ? "File: " : "Artifact: ", title: oneLine(next.title), verb: "", note: "", content: null, language: "" };
    part.language = languageLabel(next.language) || (own(TYPE_LANGUAGES, next.type) ? TYPE_LANGUAGES[next.type] : "");
    function problem(verb, note) {
      part.verb = verb;
      part.note = note;
      warnings.add(noun + " \"" + part.title + "\": " + note);
      return part;
    }
    // The file did change, or may have, only not in a way that can be shown. From here on
    // its text is unknown until it is written as a whole again. The last printed version
    // stays known: it is what the size limit keeps when no other follows.
    function unseen(why, verb) {
      if (prev) state[key] = { title: next.title, type: "", language: next.language, content: null, part: prev.part };
      return problem(verb || "changed", why + ", so its text is not shown" +
        (input.hint ? "; \"Include tool calls\" shows the " + (verb ? "call" : "change") : ""));
    }
    if (input.file && !failed) return unseen("the chat data has no result for this call", "not confirmed");
    if (failed && failed !== "ok") return problem("call failed", "the call " + failed + " and was not applied");
    if (command === "create" || command === "rewrite" || command === "write") {
      if (typeof input.content !== "string" && input.file) return unseen("the call does not hold the text");
      if (typeof input.content !== "string") return problem(command + " not applied", "the call has no content");
      next.content = input.content;
      part.verb = command === "create" || (command === "write" && !prev) ? "created" : "rewritten";
    } else if (command === "update") {
      var oldStr = str(input.old_str), newStr = str(input.new_str);
      // A call cut off while it was written: a missing text is no deletion.
      if (input.file && (typeof input.old_str !== "string" || typeof input.new_str !== "string")) {
        return unseen("the call does not hold the whole change");
      }
      if (!prev || typeof prev.content !== "string") {
        if (input.file) return unseen("the earlier content of this file is not in the exported messages");
        return problem("update not applied", "no earlier content of this artifact is in the exported messages");
      }
      // One pass over the content and the searched text, and one copy.
      replay.work += prev.content.length + oldStr.length;
      var pieces = [], from = 0;
      if (replay.work <= LIMITS.replayChars) eachMatch(prev.content, oldStr, function (at) {
        replay.work += newStr.length + MATCH_COST;
        if (replay.work > LIMITS.replayChars) return false;
        pieces.push(prev.content.slice(from, at), newStr);
        from = at + oldStr.length;
        return input.everywhere === true;
      });
      if (replay.work > LIMITS.replayChars) {
        if (input.file) return unseen("the artifact replay limit was reached");
        return problem("update not applied", "the artifact replay limit was reached");
      }
      if (!pieces.length && input.file) return unseen("the file was changed in a way the chat data does not hold");
      if (!pieces.length) return problem("update not applied", "the text to replace was not found");
      next.content = pieces.join("") + prev.content.slice(from);
      part.verb = "updated";
    } else {
      return problem("unknown command", "unknown command \"" + oneLine(command) + "\"");
    }
    part.content = next.content;
    next.part = part;
    if (!prev) {
      if ((state.n || 0) >= LIMITS.artifacts) {
        warnings.once("more than " + LIMITS.artifacts + " artifacts and files: later ones are not replayed");
        part.last = true; // not followed any further
        return part;
      }
      state.n = (state.n || 0) + 1;
    }
    state[key] = next;
    return part;
  }

  // ---- message model, shared by Markdown and HTML --------------------------

  function filesOf(m) {
    var out = [], seen = Object.create(null);
    list(m.files).concat(list(m.files_v2)).forEach(function (f) {
      if (!isObject(f)) return;
      var id = str(f.file_uuid) || str(f.uuid);
      if (id && seen[id]) return;
      if (id) seen[id] = true;
      out.push({
        id: id,
        name: oneLine(f.file_name) || "unnamed file",
        kind: oneLine(f.file_kind),
        size: formatSize(typeof f.size_bytes === "number" ? f.size_bytes : f.file_size)
      });
    });
    return out;
  }

  function addSources(sources, seen, citation) {
    if (!isObject(citation)) return;
    [citation].concat(list(citation.sources)).forEach(function (c) {
      if (!isObject(c)) return;
      var url = str(c.url), title = oneLine(c.title);
      if (!url && !title) return;
      var key = "$" + url + "\n" + (url ? "" : title);
      if (seen[key]) return;
      seen[key] = true;
      sources.push({ url: url, title: title });
    });
  }

  function resultText(content, warnings) {
    if (!Array.isArray(content)) return pretty(content === undefined ? "" : content, warnings);
    return content.map(function (c) {
      return isObject(c) && c.type === "text" && typeof c.text === "string" ? c.text : pretty(c, warnings);
    }).join("\n");
  }

  function buildMessage(m, state, fileNames, replay, opts, warnings) {
    var msg = {
      who: m.sender === "human" ? "You" : (m.sender === "assistant" ? "Claude" : "Unknown sender"),
      role: m.sender === "human" ? "human" : "assistant",
      time: formatTime(m.created_at),
      notes: [], parts: [], sources: [], files: filesOf(m), attachments: [], artifacts: 0, fileCalls: 0
    };
    if (m.sender === "assistant") {
      if (m.stop_reason === "user_canceled") msg.notes.push("stopped");
      if (m.stop_reason === "max_tokens") msg.notes.push("cut off at the length limit");
    }
    if (m.truncated === true) msg.notes.push("truncated");

    list(m.attachments).forEach(function (a) {
      if (!isObject(a)) return;
      msg.attachments.push({
        name: oneLine(a.file_name) || "Pasted text",
        size: formatSize(a.file_size),
        text: typeof a.extracted_content === "string" ? a.extracted_content : ""
      });
    });

    var blocks = list(m.content);
    if (!blocks.length && str(m.text)) blocks = [{ type: "text", text: m.text }];
    var seen = Object.create(null), results = replay.results, shown = replay.shown;

    blocks.forEach(function (b) {
      if (!isObject(b)) return;
      var type = str(b.type);
      if (type === "text" || type === "voice_note" || type === "connector_text") {
        if (str(b.text)) msg.parts.push({ kind: "text", text: b.text });
        list(b.citations).forEach(function (c) { addSources(msg.sources, seen, c); });
      } else if (type === "thinking" || type === "redacted_thinking") {
        if (!opts.thinking) return;
        var thought = str(b.thinking) || list(b.summaries).map(function (s) {
          return isObject(s) ? str(s.summary) : str(s);
        }).filter(Boolean).join("\n");
        msg.parts.push({ kind: "thinking", text: thought || "(thinking is hidden)" });
      } else if (type === "tool_use") {
        if (b.name === "artifacts" && isObject(b.input)) {
          if (str(b.id)) shown["$" + b.id] = true;
          msg.parts.push(applyArtifact(state, b.input, results["$" + str(b.id)], replay, warnings));
          msg.artifacts++;
          return;
        }
        var call = fileCall(b), whose = whoseTool(b);
        // The result has to come from the same tool.
        if (call && replay.foreign["$" + str(b.id)]) { call = null; whose = "unknown"; }
        if (!call && whose === "unknown" && !opts.tools && filePathOf(b)) {
          var by = oneLine(b.name) + (oneLine(b.integration_name) ? " (" + oneLine(b.integration_name) + ")" : "");
          var gap = "file \"" + oneLine(filePathOf(b)) + "\": the tool " + by + " may not be Claude's own, so its text is not shown; " +
            "\"Include tool calls\" shows the call";
          msg.parts.push({ kind: "note", text: gap });
          warnings.add(gap);
        }
        if (call) {
          call.hint = !opts.tools;
          var file = applyArtifact(state, call, results["$" + str(b.id)], replay, warnings);
          msg.parts.push(file);
          msg.fileCalls++;
          // With its text shown the call itself would only repeat it. Without, it is the
          // one place that has what was tried.
          if (file.content !== null) {
            shown["$" + b.id] = true;
            return;
          }
        }
        if (opts.tools) {
          msg.parts.push({
            kind: "tool", label: "Tool call: " + (oneLine(b.name) || "unknown"),
            text: pretty(b.input === undefined ? {} : b.input, warnings), language: "json"
          });
        }
      } else if (type === "tool_result") {
        if (!opts.tools || shown["$" + str(b.tool_use_id)]) return;
        msg.parts.push({
          kind: "tool",
          label: "Tool result: " + (oneLine(b.name) || "unknown") + (b.is_error === true ? " (error)" : ""),
          text: resultText(b.content, warnings), language: ""
        });
      } else if (type === "image") {
        var name = fileNames["$" + str(b.file_uuid)];
        msg.parts.push({ kind: "note", text: "Image" + (name ? ": " + name : "") });
      } else if (type === "flag" || type === "token_replay") {
        return;
      } else if (str(b.text)) {
        msg.parts.push({ kind: "text", text: b.text });
      } else {
        msg.parts.push({ kind: "note", text: "Content of type \"" + (oneLine(type) || "unknown") + "\" is not exported" });
        warnings.add("block type \"" + oneLine(type) + "\" is not exported");
      }
    });
    return msg;
  }

  // What became of each tool call: "ok" or how it failed. The result can be in another
  // message than the call. Two answers for one call: the failure counts.
  function resultsIn(order) {
    var out = Object.create(null);
    order.forEach(function (m) {
      list(m.content).forEach(function (b) {
        if (!isObject(b) || b.type !== "tool_result" || !str(b.tool_use_id)) return;
        var id = "$" + b.tool_use_id;
        if (b.is_error === true) out[id] = "returned an error";
        else if (b.cancelled === true) out[id] = "was cancelled";
        else if (!out[id]) out[id] = "ok";
      });
    });
    return out;
  }

  function foreignResults(order) {
    var out = Object.create(null);
    order.forEach(function (m) {
      list(m.content).forEach(function (b) {
        if (isObject(b) && b.type === "tool_result" && whoseTool(b) !== "own") out["$" + str(b.tool_use_id)] = true;
      });
    });
    return out;
  }

  function buildModel(tree, t, order, opts, warnings) {
    // Artifact state follows the ancestors of a message, never a sibling branch.
    var states = Object.create(null), numbers = Object.create(null), messages = [];
    var replay = { work: 0, results: resultsIn(order), foreign: foreignResults(order), shown: Object.create(null) };
    var fileNames = Object.create(null); // an image block names its file by uuid only
    order.forEach(function (m) {
      filesOf(m).forEach(function (f) { if (f.id) fileNames["$" + f.id] = f.name; });
    });
    order.forEach(function (m, i) {
      var parentId = str(m.parent_message_uuid);
      var parentState = states[parentId];
      var usesArtifacts = list(m.content).some(writesFileOrArtifact);
      var state = parentState || Object.create(null);
      if (usesArtifacts) {
        state = Object.create(null);
        for (var k in parentState) state[k] = parentState[k];
      }
      states[m.uuid] = state;
      numbers[m.uuid] = i + 1;
      var msg = buildMessage(m, state, fileNames, replay, opts, warnings);
      msg.number = 0;
      if (opts.allVersions) {
        msg.number = i + 1;
        var siblings = t.kids[parentId || ROOT_UUID] || [];
        if (siblings.length > 1) {
          msg.notes.unshift("version " + (siblings.indexOf(m) + 1) + " of " + siblings.length);
        }
        if (i > 0 && order[i - 1].uuid !== parentId && numbers[parentId]) {
          msg.notes.push("follows message " + numbers[parentId]);
        }
      }
      messages.push(msg);
    });
    markLast(order, states);
    limitArtifacts(messages, warnings);
    return messages;
  }

  // The versions that are the newest one at the end of some branch. A version that one
  // branch replaces can still be the last word of its sibling, so this is asked at the
  // ends and not where a version is replaced.
  function markLast(order, states) {
    var goesOn = Object.create(null), seen = Object.create(null);
    order.forEach(function (m) {
      seen[m.uuid] = true;
      if (seen[str(m.parent_message_uuid)]) goesOn[str(m.parent_message_uuid)] = true;
    });
    order.forEach(function (m) {
      if (goesOn[m.uuid]) return;
      var state = states[m.uuid];
      for (var k in state) if (state[k].part) state[k].part.last = true;
    });
  }

  // Every update prints the whole artifact, so the output grows with the square
  // of the number of updates.
  function limitArtifacts(messages, warnings) {
    var printed = 0;
    messages.forEach(function (msg) {
      msg.parts.forEach(function (p) {
        if (p.kind !== "artifact" || p.content === null) return;
        var total = printed + p.content.length;
        if (total <= LIMITS.artifactChars || (p.last && total <= LIMITS.artifactHardChars)) {
          printed = total;
          return;
        }
        p.content = null;
        p.note = "content left out: the artifact size limit was reached";
        warnings.once("artifact size limit reached: some artifact versions are only named");
      });
    });
  }

  function utcOffset(d) {
    var minutes = -d.getTimezoneOffset(), a = Math.abs(minutes);
    return "UTC" + (minutes < 0 ? "-" : "+") + pad(Math.floor(a / 60)) + ":" + pad(a % 60);
  }

  function headerLines(tree, count, opts) {
    var lines = [["Exported", formatTime(opts.now) + " (" + utcOffset(opts.now) + ")"], ["Messages", String(count)]];
    if (oneLine(tree.model)) lines.push(["Model", oneLine(tree.model)]);
    if (opts.allVersions) lines.push(["Versions", "all"]);
    return lines;
  }

  function headingText(msg) {
    return (msg.number ? msg.number + ". " : "") + msg.who +
      (msg.time ? " - " + msg.time : "") +
      (msg.notes.length ? " (" + msg.notes.join(", ") + ")" : "");
  }

  function itemLabel(f) {
    var detail = [f.kind, f.size].filter(Boolean).join(", ");
    return detail ? " (" + detail + ")" : "";
  }

  // ---- URLs ----------------------------------------------------------------

  function safeUrl(url) {
    return url.length <= MAX_URL && /^(?:https?:\/\/|mailto:)/i.test(url) &&
      !/[\u0000-\u0020\u007f-\u009f\s"<>`]/.test(url);
  }

  // ---- Markdown ------------------------------------------------------------

  function mdEscape(s) { return s.replace(/[\\`*_\[\]<>#|~&]/g, "\\$&"); }

  function mdUrl(url) {
    return url.replace(/[()\\]/g, function (c) { return "%" + c.charCodeAt(0).toString(16).toUpperCase(); });
  }

  function fence(body, language) {
    var longest = 2, m, re = /`+/g;
    while ((m = re.exec(body)) !== null) if (m[0].length > longest) longest = m[0].length;
    var ticks = new Array(longest + 2).join("`");
    return ticks + language + "\n" + body + (/\n$/.test(body) ? "" : "\n") + ticks;
  }

  // A reply that was stopped inside a code block must not swallow what follows.
  // Only a fence open at the top level does that: one inside a list item or a
  // quote ends with its container, at the blank line and the unindented text we
  // write next, and a closing fence there would open a new one. So follow the
  // block structure far enough to know where the last fence belongs.
  var HTML_BLOCKS = [
    [/^<(?:script|pre|style|textarea)(?:\s|>|$)/i, /<\/(?:script|pre|style|textarea)>/i],
    [/^<!--/, /-->/],
    [/^<\?/, /\?>/],
    [/^<!\[CDATA\[/, /\]\]>/],
    [/^<![A-Za-z]/, />/]
  ];
  var HTML_TAG_BLOCK = new RegExp("^</?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|" +
    "colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|" +
    "header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|" +
    "section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\\s|/?>|$)", "i");
  var LONE_TAG = /^<\/?[A-Za-z][A-Za-z0-9\-]*(?:\s[^<>]*)?\/?>\s*$/;
  var MARKER = /^( {0,3})([-+*]|\d{1,9}[.)])( +|$)/;

  function expandTabs(line) {
    if (line.indexOf("\t") < 0) return line;
    var parts = line.split("\t"), out = parts[0];
    for (var i = 1; i < parts.length; i++) out += "    ".slice(out.length % 4) + parts[i];
    return out;
  }

  function closeOpenFence(text) {
    var boxes = [];      // open containers: 0 for a quote, else a list item
    var fenceMark = "", html = null, paragraph = false;
    splitLines(text).forEach(function (raw) {
      var line = expandTabs(raw), pos = 0, matched = 0, m, box;
      for (; matched < boxes.length; matched++) {
        box = boxes[matched];
        var rest = line.slice(pos);
        if (!box) {
          m = /^ {0,3}> ?/.exec(rest);
          if (!m) break;
          pos += m[0].length;
        } else if (!rest.trim()) {
          if (box.empty) break;
        } else {
          if (indentOf(rest) < box.width) break;
          pos += box.width;
          box.empty = false;
        }
      }
      var tail = line.slice(pos), all = matched === boxes.length;
      if (fenceMark) {
        if (all) {
          if (closesFence(tail, fenceMark)) fenceMark = "";
          return;
        }
        fenceMark = ""; // it ended with its container
      }
      if (html) {
        if (all) {
          if (html === "blank" ? !tail.trim() : html.test(tail)) html = null;
          return;
        }
        html = null;
      }
      var opened = false;
      for (;;) {
        tail = line.slice(pos);
        m = /^ {0,3}> ?/.exec(tail);
        var item = m ? null : MARKER.exec(tail);
        if (item && (isRule(tail) || (paragraph && all && !opened &&
          (!tail.slice(item[0].length).trim() || (/\d/.test(item[2]) && parseInt(item[2], 10) !== 1))))) item = null;
        if (!m && !item) break;
        if (!opened) { boxes.length = matched; opened = true; paragraph = false; }
        if (m) {
          boxes.push(0);
          pos += m[0].length;
        } else {
          var empty = !tail.slice(item[0].length).trim();
          var gap = empty || item[3].length > 4 ? 1 : item[3].length;
          var width = item[1].length + item[2].length + gap;
          boxes.push({ width: width, empty: empty });
          pos += Math.min(width, tail.length);
        }
      }
      tail = line.slice(pos);
      var indent = indentOf(tail), body = tail.slice(indent);
      var fence = indent < 4 ? openFence(body) : null;
      var block = null;
      if (indent < 4 && body.charAt(0) === "<") {
        for (var k = 0; k < HTML_BLOCKS.length && !block; k++) {
          if (HTML_BLOCKS[k][0].test(body)) block = HTML_BLOCKS[k][1];
        }
        if (!block && (HTML_TAG_BLOCK.test(body) || (!paragraph && LONE_TAG.test(body)))) block = "blank";
      }
      var ends = fence || block || (indent < 4 && (HEADING.test(body) || isRule(body)));
      if (!opened && !all) {
        if (paragraph && body && !ends) return; // a lazy continuation line
        boxes.length = matched;
        paragraph = false;
      }
      if (fence) fenceMark = fence.mark;
      else if (block && !(block !== "blank" && block.test(body))) html = block;
      paragraph = !ends && !!body && (paragraph || indent < 4);
    });
    return fenceMark && !boxes.length ? text + "\n" + fenceMark : text;
  }

  function renderMarkdown(tree, messages, opts) {
    var out = ["# " + mdEscape(oneLine(tree.name) || "Untitled chat")];
    out.push(headerLines(tree, messages.length, opts).map(function (l) {
      return "- " + l[0] + ": " + mdEscape(l[1]);
    }).join("\n"));
    messages.forEach(function (msg) {
      out.push("## " + headingText(msg)); // only our own words, numbers and dates
      if (msg.files.length) {
        out.push("Files:\n" + msg.files.map(function (f) {
          return "- " + mdEscape(f.name + itemLabel(f));
        }).join("\n"));
      }
      msg.attachments.forEach(function (a) {
        out.push("Attachment: " + mdEscape(a.name + itemLabel(a)));
        if (a.text) out.push(fence(a.text, ""));
      });
      msg.parts.forEach(function (p) {
        if (p.kind === "text") out.push(closeOpenFence(p.text));
        else if (p.kind === "thinking") out.push("**Thinking**\n\n" + fence(p.text, "text"));
        else if (p.kind === "tool") out.push("**" + mdEscape(p.label) + "**\n\n" + fence(p.text, p.language));
        else if (p.kind === "note") out.push("*[" + mdEscape(p.text) + "]*");
        else {
          out.push("**" + p.label + mdEscape(p.title) + "** (" + mdEscape(p.verb) + ")");
          if (p.note) out.push("> " + mdEscape(p.note));
          if (p.content !== null) out.push(fence(p.content, p.language));
        }
      });
      if (msg.sources.length) {
        out.push("Sources:\n\n" + msg.sources.map(function (s, i) {
          var title = mdEscape(s.title || s.url);
          var link = !s.url ? title : (safeUrl(s.url) ? "[" + title + "](" + mdUrl(s.url) + ")"
            : title + " - " + mdEscape(oneLine(s.url)));
          return (i + 1) + ". " + link;
        }).join("\n"));
      }
    });
    return out.join("\n\n") + "\n";
  }

  // ---- HTML: inline Markdown -----------------------------------------------

  var ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" };

  function esc(s) {
    return String(s)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "\ufffd")
      .replace(/[&<>"']/g, function (c) { return ENTITIES[c]; });
  }

  function anchor(url, inner) {
    return "<a href=\"" + esc(url) + "\" rel=\"noopener noreferrer\">" + inner + "</a>";
  }

  function isSpace(c) { return /\s/.test(c); }
  function isPunct(c) { return /[!-\/:-@\[-`{-~\u2010-\u2027\u3000-\u303f]/.test(c); }

  // "(url)" or "(url "title")" starting after the "(". The closing paren and the
  // next blank are looked up, not scanned for, so that a run of "[a](" stays linear.
  function parseDestination(s, p, links) {
    var n = s.length, i = p, url, stop;
    while (i < n && i - p < 16 && isSpace(s.charAt(i))) i++;
    if (s.charAt(i) === "<") {
      var rel = s.slice(i + 1, i + 2 + MAX_URL).indexOf(">");
      if (rel < 0) return null;
      url = s.slice(i + 1, i + 1 + rel);
      i += rel + 2;
    } else {
      var space = links.nextSpace(i), close = links.parens[p - 1];
      stop = close !== undefined && close < space ? close : space;
      if (stop - i > MAX_URL) return null;
      url = s.slice(i, stop);
      i = stop;
    }
    var skip = i;
    while (i < n && i - skip < 16 && isSpace(s.charAt(i))) i++;
    var q = s.charAt(i);
    if (q === "\"" || q === "'") {
      var end = s.slice(i + 1, i + 514).indexOf(q);
      if (end < 0) return null;
      i += end + 2;
      skip = i;
      while (i < n && i - skip < 16 && isSpace(s.charAt(i))) i++;
    }
    if (s.charAt(i) !== ")" || !url) return null;
    return { url: url, end: i + 1 };
  }

  // Matching pairs of one kind of bracket: opening position -> closing position.
  function matchPairs(s, open, close) {
    var match = Object.create(null), stack = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c === "\\") i++;
      else if (c === open) stack.push(i);
      else if (c === close && stack.length) match[stack.pop()] = i;
    }
    return match;
  }

  function linkIndex(s) {
    var spaces = null;
    return {
      brackets: matchPairs(s, "[", "]"),
      parens: matchPairs(s, "(", ")"),
      nextSpace: function (i) {
        if (!spaces) {
          spaces = [];
          var blank = /\s/g, m;
          while ((m = blank.exec(s)) !== null) spaces.push(m.index);
        }
        var low = 0, high = spaces.length;
        while (low < high) {
          var mid = (low + high) >> 1;
          if (spaces[mid] < i) low = mid + 1;
          else high = mid;
        }
        return low < spaces.length ? spaces[low] : s.length;
      }
    };
  }

  // A bare http(s) URL at i: its end without the punctuation of the sentence.
  // Returns how much of s was read; url is null when it is not to be linked.
  function bareUrl(s, i) {
    var limit = s.slice(i, i + MAX_URL + 1).search(/[\s<>"`]/);
    if (limit < 0) limit = Math.min(s.length - i, MAX_URL + 1);
    var url = s.substr(i, limit), length = url.length;
    if (length > MAX_URL) return { url: null, read: length };
    var spare = { ")": 0, "]": 0 }, k;
    for (k = 0; k < length; k++) {
      var c = url.charAt(k);
      if (c === ")" || c === "]") spare[c]++;
      else if (c === "(") spare[")"]--;
      else if (c === "[") spare["]"]--;
    }
    while (length) {
      var last = url.charAt(length - 1);
      if (spare[last] > 0) spare[last]--;
      else if ("?!.,:;*_~'".indexOf(last) < 0) break;
      length--;
    }
    url = url.slice(0, length);
    var hasHost = /^https?:\/\/[^\/]/i.test(url);
    return { url: hasHost && safeUrl(url) ? url : null, read: length || limit };
  }

  function inline(s, inLink) {
    if (!s) return "";
    var tokens = [], text = "", i = 0, n = s.length;
    var special = /[\\`\[!<*_~\n]|https?:\/\//gi;
    var links = linkIndex(s);
    var ticks = Object.create(null), tickRun = /`+/g, m;
    while ((m = tickRun.exec(s)) !== null) {
      (ticks[m[0].length] || (ticks[m[0].length] = { at: [], next: 0 })).at.push(m.index);
    }
    var stack = [], openCount = { "*": 0, "_": 0, "~": 0 };

    function flush() { if (text) { tokens.push(esc(text)); text = ""; } }
    function raw(html) { flush(); tokens.push(html); }

    while (i < n) {
      special.lastIndex = i;
      var hit = special.exec(s);
      var at = hit ? hit.index : n;
      if (at > i) { text += s.slice(i, at); i = at; continue; }
      var c = s.charAt(i), next = s.charAt(i + 1);

      if (c === "h" || c === "H") {
        var bare = inLink || /[A-Za-z0-9]/.test(s.charAt(i - 1)) ? { url: null, read: 4 } : bareUrl(s, i);
        if (bare.url) raw(anchor(bare.url, esc(bare.url)));
        else text += s.substr(i, bare.read);
        i += bare.read;
      } else if (c === "\\") {
        if (next && next !== "\n" && isPunct(next)) { text += next; i += 2; }
        else { if (next !== "\n") text += c; i++; }
      } else if (c === "\n") {
        var end = text.length;
        while (end && text.charAt(end - 1) === " ") end--;
        text = text.slice(0, end);
        raw("<br>\n");
        i++;
      } else if (c === "`") {
        var len = 1;
        while (s.charAt(i + len) === "`") len++;
        var runs = ticks[len], close = -1;
        if (runs) {
          while (runs.next < runs.at.length && runs.at[runs.next] < i + len) runs.next++;
          if (runs.next < runs.at.length) close = runs.at[runs.next];
        }
        if (close < 0) { text += s.substr(i, len); i += len; continue; }
        var code = s.slice(i + len, close).replace(/\n/g, " ");
        if (code.length > 2 && code.charAt(0) === " " && code.charAt(code.length - 1) === " " && code.trim()) {
          code = code.slice(1, -1);
        }
        raw("<code>" + esc(code) + "</code>");
        i = close + len;
      } else if (c === "[" || (c === "!" && next === "[")) {
        var image = c === "!";
        var open = image ? i + 1 : i;
        var shut = links.brackets[open];
        var dest = shut !== undefined && s.charAt(shut + 1) === "(" ? parseDestination(s, shut + 2, links) : null;
        if (dest && image) {
          var alt = s.slice(open + 1, shut);
          var shown = safeUrl(dest.url) && !inLink ? anchor(dest.url, esc(dest.url)) : esc(dest.url);
          raw("<span class=\"image\">[image" + (alt ? ": " + esc(alt) : "") + "]</span> " + shown);
          i = dest.end;
        } else if (dest && !inLink && safeUrl(dest.url)) {
          raw(anchor(dest.url, inline(s.slice(open + 1, shut), true) || esc(dest.url)));
          i = dest.end;
        } else {
          text += c;
          i++;
        }
      } else if (c === "<") {
        var auto = null;
        if (!inLink && (s.substr(i + 1, 4).toLowerCase() === "http" || s.substr(i + 1, 7).toLowerCase() === "mailto:")) {
          var gt = s.slice(i + 1, i + 2 + MAX_URL).indexOf(">");
          if (gt >= 0 && safeUrl(s.slice(i + 1, i + 1 + gt))) auto = s.slice(i + 1, i + 1 + gt);
        }
        if (auto !== null) { raw(anchor(auto, esc(auto))); i += auto.length + 2; }
        else { text += c; i++; }
      } else if (c === "*" || c === "_" || c === "~") {
        var count = 1;
        while (s.charAt(i + count) === c) count++;
        var before = i ? s.charAt(i - 1) : " ";
        var after = i + count < n ? s.charAt(i + count) : " ";
        var left = !isSpace(after) && (!isPunct(after) || isSpace(before) || isPunct(before));
        var right = !isSpace(before) && (!isPunct(before) || isSpace(after) || isPunct(after));
        var canOpen = left, canClose = right;
        if (c === "_") {
          canOpen = left && (!right || isPunct(before));
          canClose = right && (!left || isPunct(after));
        }
        if (c === "~" && count !== 2) { canOpen = false; canClose = false; }
        flush();
        var d = { ch: c, n: count, open: [], close: [] };
        tokens.push(d);
        if (canClose) {
          while (d.n > 0 && openCount[c] > 0 && (c !== "~" || d.n >= 2)) {
            while (stack[stack.length - 1].ch !== c) openCount[stack.pop().ch]--;
            var o = stack[stack.length - 1];
            var use = c === "~" || (o.n >= 2 && d.n >= 2) ? 2 : 1;
            var tag = c === "~" ? "del" : (use === 2 ? "strong" : "em");
            o.open.push("<" + tag + ">");
            d.close.push("</" + tag + ">");
            o.n -= use;
            d.n -= use;
            if (o.n <= 0) { stack.pop(); openCount[c]--; }
          }
        }
        if (canOpen && d.n > 0) { stack.push(d); openCount[c]++; }
        i += count;
      } else {
        text += c;
        i++;
      }
    }
    flush();
    return tokens.map(function (t) {
      if (typeof t === "string") return t;
      return t.close.join("") + new Array(t.n + 1).join(t.ch) + t.open.reverse().join("");
    }).join("");
  }

  // ---- HTML: block Markdown ------------------------------------------------

  var LIST_ITEM = /^([ \t]*)([-+*]|\d{1,9}[.)])(?:([ \t]+)([\s\S]*))?$/;
  var FENCE = /^([ \t]{0,3})(`{3,}|~{3,})([\s\S]*)$/;
  var HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)([\s\S]*)$/;
  var QUOTE = /^ {0,3}>/;

  function indentOf(line) {
    var w = 0;
    for (var i = 0; i < line.length; i++) {
      var c = line.charAt(i);
      if (c === " ") w++;
      else if (c === "\t") w += 4;
      else break;
    }
    return w;
  }

  function dedent(line, width) {
    var i = 0, w = 0;
    while (w < width && i < line.length) {
      var c = line.charAt(i);
      if (c === " ") w++;
      else if (c === "\t") w += 4;
      else break;
      i++;
    }
    return line.slice(i);
  }

  function isRule(line) {
    var t = line.trim(), mark = t.charAt(0), count = 0;
    if ((mark !== "-" && mark !== "*" && mark !== "_") || indentOf(line) > 3) return false;
    for (var i = 0; i < t.length; i++) {
      var c = t.charAt(i);
      if (c === mark) count++;
      else if (c !== " " && c !== "\t") return false;
    }
    return count >= 3;
  }

  function openFence(line) {
    var m = FENCE.exec(line);
    if (!m || (m[2].charAt(0) === "`" && m[3].indexOf("`") >= 0)) return null;
    return { indent: m[1].length, mark: m[2], info: m[3].trim() };
  }

  function closesFence(line, mark) {
    var t = line.trim();
    if (indentOf(line) > 3 || t.length < mark.length) return false;
    for (var i = 0; i < t.length; i++) if (t.charAt(i) !== mark.charAt(0)) return false;
    return true;
  }

  function splitRow(line) {
    var t = line.trim(), cells = [], cell = "";
    for (var i = t.charAt(0) === "|" ? 1 : 0; i < t.length; i++) {
      var c = t.charAt(i);
      if (c === "\\" && t.charAt(i + 1) === "|") { cell += "|"; i++; }
      else if (c === "|") { cells.push(cell.trim()); cell = ""; }
      else cell += c;
    }
    if (cell.trim()) cells.push(cell.trim());
    return cells;
  }

  // Column alignment classes when lines[i] and lines[i+1] open a table.
  function tableAt(lines, i) {
    if (i + 1 >= lines.length || lines[i].indexOf("|") < 0 || lines[i + 1].indexOf("-") < 0) return null;
    var delimiter = lines[i + 1];
    if (!/^[ \t|:\-]+$/.test(delimiter) || delimiter.indexOf("|") < 0) return null;
    var cells = splitRow(delimiter);
    if (!cells.length || cells.length > MAX_COLUMNS || splitRow(lines[i]).length !== cells.length) return null;
    var align = [];
    for (var k = 0; k < cells.length; k++) {
      if (!/^:?-+:?$/.test(cells[k])) return null;
      var l = cells[k].charAt(0) === ":", r = cells[k].charAt(cells[k].length - 1) === ":";
      align.push(l && r ? " class=\"c\"" : (r ? " class=\"r\"" : ""));
    }
    return align;
  }

  function codeBlock(body, language) {
    return (language ? "<div class=\"lang\">" + esc(language) + "</div>" : "") +
      "<pre><code>" + esc(body) + "</code></pre>";
  }

  function interrupts(lines, i) {
    var line = lines[i];
    if (openFence(line) || HEADING.test(line) || QUOTE.test(line) || isRule(line)) return true;
    var m = LIST_ITEM.exec(line);
    if (m && m[4] && (!/\d/.test(m[2]) || parseInt(m[2], 10) === 1)) return true;
    return tableAt(lines, i) !== null;
  }

  // ctx: { cells: table cells written so far, warnings }
  function renderBlocks(lines, depth, tight, out, ctx) {
    var i = 0, n = lines.length;
    while (i < n) {
      var line = lines[i];
      if (!line.trim()) { i++; continue; }
      var f = openFence(line);
      if (f) {
        var body = [];
        for (i++; i < n && !closesFence(lines[i], f.mark); i++) body.push(dedent(lines[i], f.indent));
        i++;
        out.push(codeBlock(body.join("\n"), f.info.split(/[ \t]/)[0].slice(0, 40)));
        continue;
      }
      if (indentOf(line) >= 4) {
        var pre = [];
        for (; i < n && (indentOf(lines[i]) >= 4 || !lines[i].trim()); i++) pre.push(dedent(lines[i], 4));
        while (pre.length && !pre[pre.length - 1].trim()) pre.pop();
        out.push(codeBlock(pre.join("\n"), ""));
        continue;
      }
      var h = HEADING.exec(line);
      if (h) {
        var title = h[2].trim(), e = title.length;
        while (e && title.charAt(e - 1) === "#") e--;
        if (!e || title.charAt(e - 1) === " ") title = title.slice(0, e).trim();
        var level = Math.min(6, h[1].length + 2);
        out.push("<h" + level + ">" + inline(title, false) + "</h" + level + ">");
        i++;
        continue;
      }
      if (isRule(line)) { out.push("<hr>"); i++; continue; }
      if (depth < MAX_DEPTH && QUOTE.test(line)) {
        var quoted = [];
        for (; i < n && QUOTE.test(lines[i]); i++) quoted.push(lines[i].replace(/^ {0,3}> ?/, ""));
        out.push("<blockquote>");
        renderBlocks(quoted, depth + 1, false, out, ctx);
        out.push("</blockquote>");
        continue;
      }
      if (depth < MAX_DEPTH && LIST_ITEM.test(line)) { i = renderList(lines, i, depth, out, ctx); continue; }
      var align = tableAt(lines, i);
      if (align) { i = renderTable(lines, i, align, out, ctx); continue; }
      var para = [line.trim()];
      for (i++; i < n && lines[i].trim() && !interrupts(lines, i); i++) para.push(lines[i].trim());
      var html = inline(para.join("\n"), false);
      out.push(tight ? html : "<p>" + html + "</p>");
    }
  }

  function renderTable(lines, i, align, out, ctx) {
    function row(cells, tag) {
      var html = "<tr>";
      for (var k = 0; k < align.length; k++) {
        html += "<" + tag + align[k] + ">" + inline(cells[k] || "", false) + "</" + tag + ">";
      }
      ctx.cells += align.length;
      return html + "</tr>";
    }
    function full() { return ctx.cells + align.length > LIMITS.tableCells; }
    var n = lines.length, start = i, end = i + 2;
    while (end < n && lines[end].trim() && lines[end].indexOf("|") >= 0) end++;
    if (!full()) {
      out.push("<table><thead>" + row(splitRow(lines[i]), "th") + "</thead><tbody>");
      for (i += 2; i < end && !full(); i++) out.push(row(splitRow(lines[i]), "td"));
      out.push("</tbody></table>");
    }
    if (i < end && (i === start || full())) {
      out.push(codeBlock(lines.slice(i, end).join("\n"), ""));
      ctx.warnings.once("table size limit reached: further table rows are shown as plain text");
    }
    return end;
  }

  function renderList(lines, i, depth, out, ctx) {
    var n = lines.length;
    var first = LIST_ITEM.exec(lines[i]);
    var base = indentOf(lines[i]);
    var ordered = /\d/.test(first[2]);
    var items = [], item = null, offset = 0, loose = false, blanks = 0;
    for (; i < n; i++) {
      var line = lines[i];
      if (!line.trim()) { blanks++; continue; }
      var ind = indentOf(line);
      var m = ind <= base && !isRule(line) ? LIST_ITEM.exec(line) : null;
      if (m && ind === base && /\d/.test(m[2]) === ordered) {
        if (blanks && item) loose = true;
        blanks = 0;
        offset = base + m[2].length + Math.min(m[3] ? m[3].length : 1, 4);
        item = [m[4] || ""];
        items.push(item);
      } else if (ind > base) {
        if (blanks) {
          item.push("");
          if (!LIST_ITEM.test(line)) loose = true;
          blanks = 0;
        }
        item.push(dedent(line, Math.min(ind, offset)));
      } else if (!blanks && !m && !interrupts(lines, i)) {
        item.push(line.trim()); // a wrapped line without indentation
      } else {
        break;
      }
    }
    var start = parseInt(first[2], 10);
    var tag = ordered ? "ol" : "ul";
    out.push("<" + tag + (ordered && start !== 1 ? " start=\"" + start + "\"" : "") + ">");
    for (var k = 0; k < items.length; k++) {
      out.push("<li>");
      renderBlocks(items[k], depth + 1, !loose, out, ctx);
      out.push("</li>");
    }
    out.push("</" + tag + ">");
    return i;
  }

  function renderMarkdownAsHtml(source, ctx) {
    var out = [];
    renderBlocks(splitLines(str(source)), 0, false, out, ctx || { cells: 0, warnings: new Warnings() });
    return out.join("\n");
  }

  // ---- HTML document -------------------------------------------------------

  var CSS = [
    ":root{color-scheme:light dark;--bg:#fff;--fg:#1d1d1f;--dim:#666;--box:#f4f4f5;--line:#ddd;--you:#eef3fb;--link:#0b57c2}",
    "@media (prefers-color-scheme:dark){:root{--bg:#1b1b1d;--fg:#e8e8ea;--dim:#a0a0a6;--box:#262629;--line:#3a3a3f;--you:#222b39;--link:#8ab4f8}}",
    "body{margin:0 auto;max-width:52rem;padding:2rem 1rem;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}",
    "h1{font-size:1.6rem}h2{font-size:.95rem;color:var(--dim);margin:0 0 .5rem}h3{font-size:1.3rem}h4{font-size:1.15rem}h5,h6{font-size:1rem}",
    "header{color:var(--dim);border-bottom:1px solid var(--line);margin-bottom:1.5rem}header h1{color:var(--fg)}",
    "article{margin:0 0 1.5rem;padding:.75rem 1rem;border-radius:.6rem}article.human{background:var(--you)}",
    "a{color:var(--link)}code,pre{font-family:ui-monospace,monospace;font-size:.9em;background:var(--box);border-radius:.3rem}",
    "code{padding:0 .25em}pre{padding:.75rem;overflow-x:auto;border:1px solid var(--line);white-space:pre}pre code{padding:0;background:none;font-size:1em;overflow-wrap:normal}",
    ".lang{color:var(--dim);font-size:.75rem;margin-bottom:-.8rem}blockquote{margin:0;padding-left:1rem;border-left:3px solid var(--line);color:var(--dim)}",
    "table{border-collapse:collapse;display:block;overflow-x:auto}th,td{border:1px solid var(--line);padding:.3rem .6rem;text-align:left}th.c,td.c{text-align:center}th.r,td.r{text-align:right}",
    "hr{border:0;border-top:1px solid var(--line)}.note,.image,.files,.sources{color:var(--dim)}details,.artifact{border:1px solid var(--line);border-radius:.5rem;padding:.4rem .75rem;margin:.75rem 0}summary{cursor:pointer}"
  ].join("\n");

  function htmlPart(p, out, ctx) {
    if (p.kind === "text") out.push(renderMarkdownAsHtml(p.text, ctx));
    else if (p.kind === "thinking") {
      out.push("<details><summary>Thinking</summary>\n" + renderMarkdownAsHtml(p.text, ctx) + "\n</details>");
    } else if (p.kind === "tool") {
      out.push("<details><summary>" + esc(p.label) + "</summary>\n" + codeBlock(p.text, p.language) + "\n</details>");
    } else if (p.kind === "note") out.push("<p class=\"note\">[" + esc(p.text) + "]</p>");
    else {
      out.push("<div class=\"artifact\"><p><strong>" + p.label + esc(p.title) + "</strong> (" + esc(p.verb) + ")</p>");
      if (p.note) out.push("<p class=\"note\">" + esc(p.note) + "</p>");
      if (p.content !== null) out.push(codeBlock(p.content, p.language));
      out.push("</div>");
    }
  }

  function renderHtml(tree, messages, opts, warnings) {
    var ctx = { cells: 0, warnings: warnings };
    var title = esc(oneLine(tree.name) || "Untitled chat");
    var out = [
      "<!doctype html>",
      "<html lang=\"en\">",
      "<head>",
      "<meta charset=\"utf-8\">",
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:\">",
      "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">",
      "<title>" + title + "</title>",
      "<style>\n" + CSS + "\n</style>",
      "</head>",
      "<body>",
      "<header><h1>" + title + "</h1>",
      "<p>" + headerLines(tree, messages.length, opts).map(function (l) {
        return esc(l[0] + ": " + l[1]);
      }).join("<br>\n") + "</p></header>"
    ];
    messages.forEach(function (msg) {
      out.push("<article class=\"" + msg.role + "\">");
      out.push("<h2>" + esc(headingText(msg)) + "</h2>");
      if (msg.files.length) {
        out.push("<ul class=\"files\">" + msg.files.map(function (f) {
          return "<li>File: " + esc(f.name + itemLabel(f)) + "</li>";
        }).join("") + "</ul>");
      }
      msg.attachments.forEach(function (a) {
        var label = "Attachment: " + esc(a.name + itemLabel(a));
        out.push(a.text ? "<details><summary>" + label + "</summary>\n" + codeBlock(a.text, "") + "\n</details>"
          : "<p class=\"files\">" + label + "</p>");
      });
      msg.parts.forEach(function (p) { htmlPart(p, out, ctx); });
      if (msg.sources.length) {
        out.push("<div class=\"sources\">Sources:<ol>" + msg.sources.map(function (s) {
          var label = esc(s.title || s.url);
          if (!s.url) return "<li>" + label + "</li>";
          return "<li>" + (safeUrl(s.url) ? anchor(s.url, label) : label + " - " + esc(s.url)) + "</li>";
        }).join("") + "</ol></div>");
      }
      out.push("</article>");
    });
    out.push("</body>", "</html>", "");
    return out.join("\n");
  }

  // ---- JSON ----------------------------------------------------------------

  function renderJson(tree, order, opts, warnings) {
    var copy = {};
    function set(key, value) { // a key called __proto__ stays a plain key
      Object.defineProperty(copy, key, { value: value, enumerable: true, writable: true, configurable: true });
    }
    Object.keys(tree).forEach(function (k) { set(k, tree[k]); });
    if (!opts.allVersions) set("chat_messages", order);
    var name = "export";
    for (var i = 2; own(copy, name); i++) name = "export_" + i; // never over a key of the tree
    set(name, {
      format_version: FORMAT_VERSION,
      exported_at: opts.now.toISOString(),
      options: { format: "json", allVersions: opts.allVersions }
    });
    var deep = tooDeep(copy);
    try {
      if (!deep) return JSON.stringify(copy, null, 2) + "\n";
    } catch (e) { /* too large with indentation */ }
    try {
      var compact = JSON.stringify(copy) + "\n";
      warnings.add("the chat data is nested too deeply or is too large to indent; written on one line");
      return compact;
    } catch (e) {
      throw new Error("the chat data is nested too deeply or is too large for JSON");
    }
  }

  // ---- file name -----------------------------------------------------------

  function fileNameFor(title, date, extension) {
    var cleaned = oneLine(title)
      .replace(/[\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
      .replace(/[\/\\:*?"<>|]+/g, "-");
    var base = "", bytes = 0;
    for (var i = 0; i < cleaned.length; i++) {
      var code = cleaned.charCodeAt(i), ch = cleaned.charAt(i), size;
      if (code >= 0xd800 && code <= 0xdfff) {
        var low = cleaned.charCodeAt(i + 1);
        if (code > 0xdbff || !(low >= 0xdc00 && low <= 0xdfff)) continue; // lone surrogate
        ch += cleaned.charAt(++i);
        size = 4;
      } else {
        size = code < 0x80 ? 1 : (code < 0x800 ? 2 : 3);
      }
      if (!base && (ch === "." || ch === "-" || ch === " ")) continue;
      if (bytes + size > MAX_NAME_BYTES) break;
      base += ch;
      bytes += size;
    }
    var end = base.length;
    while (end && " .-".indexOf(base.charAt(end - 1)) >= 0) end--;
    return (base.slice(0, end) || "chat") + " " + formatDate(date) + "." + extension;
  }

  // ---- entry ---------------------------------------------------------------

  var FORMATS = {
    markdown: { extension: "md", mime: "text/markdown;charset=utf-8" },
    html: { extension: "html", mime: "text/html;charset=utf-8" },
    json: { extension: "json", mime: "application/json" }
  };

  function formatChatExport(tree, options) {
    var o = options || {};
    if (!own(FORMATS, o.format)) throw new Error("unknown export format: " + o.format);
    if (!isObject(tree) || !Array.isArray(tree.chat_messages)) throw new Error("no chat_messages in the chat data");
    var opts = {
      format: o.format,
      allVersions: o.allVersions === true,
      thinking: o.thinking === true,
      tools: o.tools === true,
      now: o.now && !isNaN(o.now.getTime()) ? o.now : new Date()
    };
    var warnings = new Warnings();
    var t = buildTree(tree, warnings);
    var order = opts.allVersions ? allPaths(t, warnings) : visiblePath(tree, t, warnings);
    var text, artifacts = 0, files = 0;
    if (opts.format === "json") {
      text = renderJson(tree, order, opts, warnings);
    } else {
      var messages = buildModel(tree, t, order, opts, warnings);
      messages.forEach(function (m) { artifacts += m.artifacts; files += m.fileCalls; });
      text = (opts.format === "html" ? renderHtml : renderMarkdown)(tree, messages, opts, warnings);
    }
    var kind = FORMATS[opts.format];
    return {
      fileName: fileNameFor(tree.name, opts.now, kind.extension),
      mime: kind.mime,
      text: text,
      stats: {
        format: opts.format,
        messages: order.length,
        totalMessages: t.all.length,
        branchPoints: t.branchPoints,
        artifacts: artifacts,
        files: files,
        warnings: warnings.result()
      }
    };
  }

  return { formatChatExport: formatChatExport, markdownToHtml: renderMarkdownAsHtml };
})();
if (typeof module !== "undefined" && module.exports) module.exports = chatExportFormat;
